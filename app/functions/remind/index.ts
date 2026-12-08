// Edge function `remind` (verify_jwt false): daily meal reminders by Web Push, called by pg_cron (see schedule.sql).
// Only callable with the x-cron-secret header matching app_secrets.CRON_SECRET.
// Body: { slot: "breakfast" | "lunch" | "shake", dry_run?: boolean }
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3";

const MESSAGES: Record<string, { body: string; url: string }> = {
  breakfast: { body: "Good morning! Time for breakfast 🍳", url: "/app/#/today" },
  lunch: { body: "Lunch time. Snap your plate before you eat 📸", url: "/app/#/meals" },
  shake: { body: "TrimShake time 🥤", url: "/app/#/today" },
};
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { autoRefreshToken: false, persistSession: false } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const must = (what: string, r: { data: any; error: any }) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data ?? []; };

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  try {
    const sec = must("secrets", await admin.from("app_secrets").select("name, value").in("name", ["CRON_SECRET", "VAPID_PUBLIC", "VAPID_PRIVATE", "VAPID_SUBJECT"]));
    const s = Object.fromEntries(sec.map((x: any) => [x.name, x.value]));
    if (!s.CRON_SECRET || req.headers.get("x-cron-secret") !== s.CRON_SECRET) return json({ error: "Not allowed." }, 401);
    const b = await req.json().catch(() => ({}));
    const slot = String(b.slot ?? ""); const msg = MESSAGES[slot];
    if (!msg) return json({ error: "Unknown slot." }, 400);
    const dryRun = b.dry_run === true;
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date()); // YYYY-MM-DD

    // active and lifestyle clients who have started; paused and done get nothing
    const clients = must("clients", await admin.from("clients").select("id, user_id, status, start_date").in("status", ["active", "lifestyle"]).lte("start_date", date));
    const userIds = clients.map((c: any) => c.user_id).filter(Boolean);
    const ids = clients.map((c: any) => c.id);
    const subs = userIds.length ? must("subscriptions", await admin.from("push_subscriptions").select("id, endpoint, keys, user_id").in("user_id", userIds)) : [];
    const ticks = ids.length ? must("checklist", await admin.from("checklist").select("client_id, item").eq("day", date).eq("done", true).in("client_id", ids)) : [];
    const posts = ids.length && slot !== "shake" ? must("posts", await admin.from("posts").select("client_id").eq("slot", slot).gte("created_at", `${date}T00:00:00+07:00`).in("client_id", ids)) : [];

    const summary = { slot, date, dry_run: dryRun, active_clients: clients.length, with_notifications: 0, skipped_done: 0, skipped_no_shake: 0, recipients: 0, sent: 0, removed: 0, errors: [] as string[] };
    const targets: any[] = [];
    for (const c of clients) {
      const mine = subs.filter((x: any) => x.user_id === c.user_id);
      if (!mine.length) continue;
      summary.with_notifications++;
      // same rule as isLifestyle() in js/plan.js: lifestyle clients have no TrimShake
      const day = Math.round((Date.parse(date) - Date.parse(c.start_date)) / 86400000) + 1;
      if (slot === "shake" && (c.status === "lifestyle" || day > 90)) { summary.skipped_no_shake++; continue; }
      const done = posts.some((p: any) => p.client_id === c.id) || ticks.some((t: any) => t.client_id === c.id &&
        (slot === "breakfast" ? t.item.startsWith("breakfast:") : slot === "shake" && t.item === "afternoon:TrimShake"));
      if (done) { summary.skipped_done++; continue; }
      summary.recipients++;
      targets.push(...mine);
    }

    if (!dryRun && targets.length) {
      if (!s.VAPID_PUBLIC || !s.VAPID_PRIVATE) throw new Error("Push keys are not set up on the server.");
      webpush.setVapidDetails(s.VAPID_SUBJECT || "mailto:admin@alvacy.com", s.VAPID_PUBLIC, s.VAPID_PRIVATE);
      const payload = JSON.stringify({ title: "#transformwithST", body: msg.body, url: msg.url });
      const dead: string[] = [];
      await Promise.all(targets.map(async (sub: any) => {
        try { await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, payload, { TTL: 3 * 3600 }); summary.sent++; }
        catch (e: any) {
          if (e?.statusCode === 404 || e?.statusCode === 410) dead.push(sub.id);
          else summary.errors.push(String(e?.statusCode || e?.message || e).slice(0, 80));
        }
      }));
      if (dead.length) { must("remove dead subscriptions", await admin.from("push_subscriptions").delete().in("id", dead)); summary.removed = dead.length; }
    }
    console.log("remind", JSON.stringify(summary));
    return json(summary);
  } catch (e) {
    const error = (e as Error).message || "Something went wrong.";
    console.error("remind failed:", error);
    return json({ error }, 500);
  }
});
