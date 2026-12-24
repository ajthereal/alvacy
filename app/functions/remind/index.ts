// Edge function `remind` (verify_jwt false): daily meal reminders by Web Push, called by pg_cron (see schedule.sql).
// Only callable with the x-cron-secret header matching app_secrets.CRON_SECRET.
// Body: { slot: "breakfast" | "lunch" | "shake" | "daily", dry_run?: boolean }
// "daily" (08:00 Jakarta): coaches get reviews due and clients who have not logged for 2 days; those clients get a nudge.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3";

const MESSAGES: Record<string, { body: string; url: string }> = {
  breakfast: { body: "Good morning. Time for breakfast, and snap your plate.", url: "/app/#/today" },
  lunch: { body: "Lunch time. Snap your plate before you eat.", url: "/app/#/meals" },
  shake: { body: "Time for your TrimShake.", url: "/app/#/today" },
};
const MISSED_BODY = "We missed you the last 2 days. Log one meal today to get back on track.";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { autoRefreshToken: false, persistSession: false } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const must = (what: string, r: { data: any; error: any }) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data ?? []; };
const dayOff = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
// Same honorific rule as firstName() in js/util.js: "Ibu Dewi Lestari" -> "Ibu Dewi".
const TITLES = new Set("ibu bu bapak pak ko koko ci cici ce cece mas mbak kak kakak om tante sis bro dr drs ir h hj pdt mr mrs ms".split(" "));
function first(n: string, fallback: string) {
  const w = String(n || "").trim().split(/\s+/).filter(Boolean);
  if (!w.length) return fallback;
  let i = 0;
  while (i < w.length - 1 && TITLES.has(w[i].toLowerCase().replace(/\.$/, ""))) i++;
  return w.slice(0, i + 1).join(" ");
}
// A coach's own record (is_self) is reminded about meals only when they switched that on, and is never reported to anyone.
const skipSelf = (c: any) => c.is_self && !c.plan?.remind;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
type Note = { userId: string; body: string; url: string };

// slot "daily": one push per coach (reviews due, clients who stopped logging) and one per client who missed 2 days.
async function planDaily(date: string, summary: Record<string, any>): Promise<Note[]> {
  const d1 = dayOff(date, -1), d2 = dayOff(date, -2);
  const clients = must("clients", await admin.from("clients").select("id, user_id, full_name, status, start_date, main_coach_id, is_self, plan").in("status", ["active", "lifestyle"]));
  const ids = clients.map((c: any) => c.id);
  summary.active_clients = clients.length;
  if (!ids.length) return [];
  const helpers = must("client_helpers", await admin.from("client_helpers").select("client_id, coach_id").in("client_id", ids));
  const reviews = must("reviews", await admin.from("reviews").select("client_id, review_date").neq("status", "done").lte("review_date", date).in("client_id", ids));
  // missed days: only clients with an account (they can log) who started at least 2 full days ago
  const eligible = clients.filter((c: any) => c.user_id && !skipSelf(c) && c.start_date && c.start_date <= d2);
  const eIds = eligible.map((c: any) => c.id);
  const posts = eIds.length ? must("posts", await admin.from("posts").select("client_id").gte("created_at", `${d2}T00:00:00+07:00`).lt("created_at", `${date}T00:00:00+07:00`).in("client_id", eIds)) : [];
  const ticks = eIds.length ? must("checklist", await admin.from("checklist").select("client_id").in("day", [d2, d1]).eq("done", true).in("client_id", eIds)) : [];
  const logged = new Set([...posts, ...ticks].map((x: any) => x.client_id));
  const missed = eligible.filter((c: any) => !logged.has(c.id));

  const byId = new Map(clients.map((c: any) => [c.id, c]));
  const coachesOf = (c: any) => [...new Set([c.main_coach_id, ...helpers.filter((h: any) => h.client_id === c.id).map((h: any) => h.coach_id)].filter(Boolean))] as string[];
  const per = new Map<string, { due: number; overdue: number; missed: string[] }>();
  const of = (id: string) => { let x = per.get(id); if (!x) per.set(id, (x = { due: 0, overdue: 0, missed: [] })); return x; };
  for (const r of reviews) {
    const c = byId.get(r.client_id); if (!c || c.is_self) continue;
    for (const k of coachesOf(c)) { const x = of(k); x.due++; if (r.review_date < date) x.overdue++; }
  }
  for (const c of missed) if (!c.is_self) for (const k of coachesOf(c)) of(k).missed.push(first(c.full_name, "A client"));

  const notes: Note[] = missed.map((c: any) => ({ userId: c.user_id, body: MISSED_BODY, url: c.is_self ? "/app/#/me" : "/app/#/today" }));
  for (const [coachId, x] of per) {
    const parts: string[] = [];
    if (x.due) parts.push(x.overdue ? `${plural(x.due, "review")} due, ${x.overdue} overdue.` : `${plural(x.due, "review")} due today.`);
    if (x.missed.length) {
      const names = [...x.missed].sort();
      parts.push(names.length === 1 ? `${names[0]} has not logged for 2 days.` : `${names[0]} and ${plural(names.length - 1, "other")} have not logged for 2 days.`);
    }
    // the coach "Needs you" tab (#/coach is the client's tab; a coach opening it is sent home anyway)
    notes.push({ userId: coachId, body: parts.join(" "), url: "/app/#/home" });
  }
  Object.assign(summary, { reviews_due: reviews.length, missed_clients: missed.length, coaches: per.size });
  return notes;
}

// meal slots: active and lifestyle clients who have started and have not done this meal yet
async function planMeal(slot: string, date: string, summary: Record<string, any>): Promise<Note[]> {
  const msg = MESSAGES[slot];
  // paused and done get nothing
  const clients = must("clients", await admin.from("clients").select("id, user_id, status, start_date, is_self, plan").in("status", ["active", "lifestyle"]).lte("start_date", date));
  const ids = clients.map((c: any) => c.id);
  const ticks = ids.length ? must("checklist", await admin.from("checklist").select("client_id, item").eq("day", date).eq("done", true).in("client_id", ids)) : [];
  const posts = ids.length && slot !== "shake" ? must("posts", await admin.from("posts").select("client_id").eq("slot", slot).gte("created_at", `${date}T00:00:00+07:00`).in("client_id", ids)) : [];
  Object.assign(summary, { active_clients: clients.length, skipped_done: 0, skipped_no_shake: 0 });
  const notes: Note[] = [];
  for (const c of clients) {
    if (!c.user_id || skipSelf(c)) continue;
    // same rules as js/plan.js: after day 90 or on lifestyle, TrimShake (dinner) is only for those who switched it on
    const day = Math.round((Date.parse(date) - Date.parse(c.start_date)) / 86400000) + 1;
    const life = c.status === "lifestyle" || day > 90;
    if (slot === "shake" && life && (c.plan?.life_shake !== true || c.plan?.mode === "free")) { summary.skipped_no_shake++; continue; }
    const done = posts.some((p: any) => p.client_id === c.id) || ticks.some((t: any) => t.client_id === c.id &&
      (slot === "breakfast" ? t.item.startsWith("breakfast:") : slot === "shake" && t.item === "afternoon:TrimShake"));
    if (done) { summary.skipped_done++; continue; }
    notes.push({ userId: c.user_id, body: slot === "shake" && life ? "Your TrimShake is dinner today." : msg.body, url: c.is_self ? "/app/#/me" : msg.url });
  }
  return notes;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  try {
    const sec = must("secrets", await admin.from("app_secrets").select("name, value").in("name", ["CRON_SECRET", "VAPID_PUBLIC", "VAPID_PRIVATE", "VAPID_SUBJECT"]));
    const s = Object.fromEntries(sec.map((x: any) => [x.name, x.value]));
    if (!s.CRON_SECRET || req.headers.get("x-cron-secret") !== s.CRON_SECRET) return json({ error: "Not allowed." }, 401);
    const b = await req.json().catch(() => ({}));
    const slot = String(b.slot ?? "");
    if (slot !== "daily" && !MESSAGES[slot]) return json({ error: "Unknown slot." }, 400);
    const dryRun = b.dry_run === true;
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date()); // YYYY-MM-DD

    const summary: Record<string, any> = { slot, date, dry_run: dryRun, with_notifications: 0, recipients: 0, sent: 0, removed: 0, errors: [] as string[] };
    const notes = slot === "daily" ? await planDaily(date, summary) : await planMeal(slot, date, summary);
    const userIds = [...new Set(notes.map((n) => n.userId))];
    const subs = userIds.length ? must("subscriptions", await admin.from("push_subscriptions").select("id, endpoint, keys, user_id").in("user_id", userIds)) : [];
    const jobs: { sub: any; payload: string }[] = [];
    for (const n of notes) {
      const mine = subs.filter((x: any) => x.user_id === n.userId);
      if (!mine.length) continue;
      summary.with_notifications++; summary.recipients++;
      const payload = JSON.stringify({ title: "#transformwithST", body: n.body, url: n.url });
      jobs.push(...mine.map((sub: any) => ({ sub, payload })));
    }
    if (dryRun) summary.preview = notes.slice(0, 50).map((n) => ({ body: n.body, url: n.url, has_push: subs.some((x: any) => x.user_id === n.userId) }));

    if (!dryRun && jobs.length) {
      if (!s.VAPID_PUBLIC || !s.VAPID_PRIVATE) throw new Error("Push keys are not set up on the server.");
      webpush.setVapidDetails(s.VAPID_SUBJECT || "mailto:admin@alvacy.com", s.VAPID_PUBLIC, s.VAPID_PRIVATE);
      const ttl = slot === "daily" ? 12 * 3600 : 3 * 3600;
      const dead: string[] = [];
      await Promise.all(jobs.map(async ({ sub, payload }) => {
        try { await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, payload, { TTL: ttl }); summary.sent++; }
        catch (e: any) {
          if (e?.statusCode === 404 || e?.statusCode === 410) dead.push(sub.id);
          else summary.errors.push(String(e?.statusCode || e?.message || e).slice(0, 80));
        }
      }));
      if (dead.length) { must("remove dead subscriptions", await admin.from("push_subscriptions").delete().in("id", [...new Set(dead)])); summary.removed = new Set(dead).size; }
    }
    console.log("remind", JSON.stringify(summary));
    return json(summary);
  } catch (e) {
    const error = (e as Error).message || "Something went wrong.";
    console.error("remind failed:", error);
    return json({ error }, 500);
  }
});
