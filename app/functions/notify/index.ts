// Edge function `notify` (verify_jwt true): sends Web Push for comment | reaction | post | review_done.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const fail = (message: string, status = 400) => json({ error: message }, status);

const URL_ = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { autoRefreshToken: false, persistSession: false } });
const SLOT: Record<string, string> = { breakfast: "breakfast", lunch: "lunch", dinner: "dinner", snack: "snack" };
// Same honorific rule as firstName() in js/util.js: "Ibu Dewi Lestari" -> "Ibu Dewi".
const TITLES = new Set("ibu bu bapak pak ko koko ci cici ce cece mas mbak kak kakak om tante sis bro dr drs ir h hj pdt mr mrs ms".split(" "));
function first(n: string, fallback: string) {
  const w = String(n || "").trim().split(/\s+/).filter(Boolean);
  if (!w.length) return fallback;
  let i = 0;
  while (i < w.length - 1 && TITLES.has(w[i].toLowerCase().replace(/\.$/, ""))) i++;
  return w.slice(0, i + 1).join(" ");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return fail("Use POST.", 405);
  let b: Record<string, any> = {};
  try { b = await req.json(); } catch { return fail("Bad request."); }
  const authz = req.headers.get("authorization") ?? "";
  if (!authz) return fail("Please sign in first.", 401);
  const userSb = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authz } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: u } = await userSb.auth.getUser(authz.replace(/^Bearer\s+/i, ""));
  const me = u?.user?.id;
  if (!me) return fail("Your session has expired. Please sign in again.", 401);
  try {
    const type = String(b.type ?? ""); const clientId = String(b.client_id ?? "");
    if (!["comment", "reaction", "post", "review_done"].includes(type)) return fail("Unknown notification type.");
    const { data: ok } = await userSb.rpc("can_see_client", { cid: clientId });
    if (ok !== true) return fail("You do not have access to this client.", 403);
    const { data: client } = await admin.from("clients").select("id, full_name, user_id, main_coach_id, team_id, is_self, share_with_leader").eq("id", clientId).maybeSingle();
    if (!client) return fail("Client not found.", 404);
    const { data: helpers } = await admin.from("client_helpers").select("coach_id").eq("client_id", clientId);
    const coachIds = [client.main_coach_id, ...(helpers ?? []).map((h: any) => h.coach_id)].filter(Boolean);
    const senderIsClient = client.user_id === me;
    const { data: sender } = await admin.from("profiles").select("full_name").eq("id", me).maybeSingle();
    const senderName = sender?.full_name || "Your coach";
    const coachName = first(senderName, "Someone").replace(/^(?!coach\b)/i, "Coach ");

    let post: any = null;
    if (type !== "review_done" && b.target_id) {
      const r = await admin.from("posts").select("id, slot, client_id").eq("id", String(b.target_id)).maybeSingle();
      post = r.data && r.data.client_id === clientId ? r.data : null;
    }
    if (type === "review_done" && senderIsClient) return fail("Only a coach can finish a review.", 403);
    const slot = post?.slot ? SLOT[post.slot] || post.slot : "";
    const toClient = !senderIsClient;
    const title = "#transformwithST";
    const postUrl = post ? `/app/#/post/${post.id}` : client.is_self ? (toClient ? "/app/#/me" : "/app/#/team") : toClient ? "/app/#/today" : `/app/#/client/${clientId}`;
    let body = "", url = postUrl;
    if (type === "comment") body = toClient ? `${coachName} replied to your ${slot || "post"}` : `${first(client.full_name, "Someone")} commented`;
    else if (type === "reaction") body = toClient ? `${coachName} reacted to your ${slot || "meal"}` : `${first(client.full_name, "Someone")} reacted to a meal`;
    else if (type === "post") { body = `${first(client.full_name, "Someone")} posted ${slot || "a meal"}`; }
    else { body = "Your review notes are ready"; url = "/app/#/coach"; }

    // client posts and client comments go to coaches; coach actions go to the client
    let recipients: string[] = senderIsClient ? coachIds : (client.user_id ? [client.user_id] : []);
    if (!senderIsClient && type === "post") recipients = []; // coaches do not post meals
    // a coach's own record: nobody hears about new meals; the owner's comments go to the team leader if shared
    if (client.is_self && senderIsClient) {
      const { data: team } = await admin.from("teams").select("leader_id").eq("id", client.team_id).maybeSingle();
      recipients = type === "comment" && client.share_with_leader && team?.leader_id ? [team.leader_id] : [];
    }
    recipients = [...new Set(recipients)].filter((id) => id !== me);
    if (!recipients.length) return json({ sent: 0, note: "No one to notify." });

    const { data: subs } = await admin.from("push_subscriptions").select("id, endpoint, keys, user_id").in("user_id", recipients);
    if (!subs?.length) return json({ sent: 0, note: "No one has turned on notifications yet." });
    const { data: sec } = await admin.from("app_secrets").select("name, value").in("name", ["VAPID_PUBLIC", "VAPID_PRIVATE", "VAPID_SUBJECT"]);
    const s = Object.fromEntries((sec ?? []).map((x: any) => [x.name, x.value]));
    if (!s.VAPID_PUBLIC || !s.VAPID_PRIVATE) return fail("Push keys are not set up on the server.", 500);
    webpush.setVapidDetails(s.VAPID_SUBJECT || "mailto:admin@alvacy.com", s.VAPID_PUBLIC, s.VAPID_PRIVATE);
    const payload = JSON.stringify({ title, body, url });
    let sent = 0; const dead: string[] = []; const errors: string[] = [];
    await Promise.all(subs.map(async (sub: any) => {
      try { await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, payload, { TTL: 86400 }); sent++; }
      catch (e: any) {
        if (e?.statusCode === 404 || e?.statusCode === 410) dead.push(sub.id);
        else errors.push(String(e?.statusCode || e?.message || e).slice(0, 80));
      }
    }));
    if (dead.length) await admin.from("push_subscriptions").delete().in("id", dead);
    return json({ sent, removed: dead.length, errors });
  } catch (e) {
    return fail((e as Error).message || "Something went wrong.", 500);
  }
});
