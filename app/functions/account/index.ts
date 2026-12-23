// Edge function `account` (verify_jwt false): invite info, coach sign-up, client claim, new invite, password reset.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const fail = (message: string, status = 400) => json({ error: message }, status);

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function cleanEmail(e: unknown) {
  const s = String(e ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : "";
}

async function createUser(email: string, password: string) {
  if (!email) throw new Error("Please enter a valid email address.");
  if (String(password ?? "").length < 8) throw new Error("Password needs at least 8 characters.");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) {
    if (/already|registered|exists/i.test(error.message)) throw new Error("This email already has an account. Please log in instead.");
    throw new Error("Could not create the account: " + error.message);
  }
  return data.user!.id;
}

async function caller(req: Request) {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data } = await admin.auth.getUser(token);
  if (!data?.user) return null;
  const { data: p } = await admin.from("profiles").select("id, role, team_id").eq("id", data.user.id).single();
  return p;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return fail("Use POST.", 405);
  let b: Record<string, any> = {};
  try { b = await req.json(); } catch { return fail("Bad request."); }

  try {
    switch (b.action) {
      case "invite_info": {
        const { data: c } = await admin.from("clients").select("full_name, user_id, main_coach_id").eq("invite_token", String(b.invite_token ?? "")).maybeSingle();
        if (!c || c.user_id) return fail("This invite link is not valid any more. Ask your coach for a new one.", 404);
        const { data: coach } = await admin.from("profiles").select("full_name").eq("id", c.main_coach_id).single();
        return json({ client_name: c.full_name, coach_name: coach?.full_name ?? "your coach" });
      }
      case "register_coach": {
        const code = String(b.join_code ?? "").trim().toLowerCase();
        const { data: team } = await admin.from("teams").select("id").eq("join_code", code).maybeSingle();
        if (!team) return fail("That team code is not right. Ask your team leader for the code.", 404);
        const name = String(b.full_name ?? "").trim();
        if (!name) return fail("Please enter your name.");
        const id = await createUser(cleanEmail(b.email), b.password);
        const { error } = await admin.from("profiles").insert({ id, full_name: name, role: "coach", team_id: team.id, phone: b.phone ?? null });
        if (error) { await admin.auth.admin.deleteUser(id); return fail("Could not save your profile: " + error.message, 500); }
        // the first coach who joins a team without a leader leads it
        const { error: lead } = await admin.from("teams").update({ leader_id: id }).eq("id", team.id).is("leader_id", null);
        if (lead) console.error("Could not set the team leader:", lead.message);
        return json({ ok: true });
      }
      case "claim_client": {
        const { data: c } = await admin.from("clients").select("id, team_id, full_name, user_id").eq("invite_token", String(b.invite_token ?? "")).maybeSingle();
        if (!c || c.user_id) return fail("This invite link is not valid any more. Ask your coach for a new one.", 404);
        if (!b.consent) return fail("Please agree to share your progress with your coaches first.");
        const email = cleanEmail(b.email);
        const id = await createUser(email, b.password);
        const { error: e1 } = await admin.from("profiles").insert({ id, full_name: c.full_name, role: "client", team_id: c.team_id });
        if (e1) { await admin.auth.admin.deleteUser(id); return fail("Could not save your profile: " + e1.message, 500); }
        const { error: e2 } = await admin.from("clients").update({ user_id: id, email, consent_at: new Date().toISOString(), invite_token: null }).eq("id", c.id);
        if (e2) { await admin.auth.admin.deleteUser(id); return fail("Could not link your account: " + e2.message, 500); }
        return json({ ok: true });
      }
      case "new_invite": {
        const me = await caller(req);
        if (!me || !(me.role === "coach" || me.role === "admin")) return fail("Please log in as a coach.", 401);
        const { data: c } = await admin.from("clients").select("id, main_coach_id, team_id, user_id").eq("id", String(b.client_id ?? "")).maybeSingle();
        if (!c) return fail("Client not found.", 404);
        if (c.user_id) return fail("This client already has an account.");
        const { data: t } = await admin.from("teams").select("leader_id").eq("id", c.team_id).single();
        const { data: h } = await admin.from("client_helpers").select("coach_id").eq("client_id", c.id).eq("coach_id", me.id).maybeSingle();
        if (!(me.role === "admin" || c.main_coach_id === me.id || t?.leader_id === me.id || h)) return fail("You are not this client's coach.", 403);
        const token = crypto.randomUUID().replace(/-/g, "").slice(0, 24);
        await admin.from("clients").update({ invite_token: token }).eq("id", c.id);
        return json({ invite_token: token });
      }
      case "set_password": {
        const me = await caller(req);
        if (!me) return fail("Please log in first.", 401);
        const { data: target } = await admin.from("profiles").select("id, team_id, role").eq("id", String(b.user_id ?? "")).maybeSingle();
        if (!target) return fail("Account not found.", 404);
        const { data: t } = await admin.from("teams").select("leader_id").eq("id", target.team_id).maybeSingle();
        let allowed = me.role === "admin" || t?.leader_id === me.id;
        if (!allowed && me.role === "coach" && target.role === "client") {
          const { data: c } = await admin.from("clients").select("id").eq("user_id", target.id).eq("main_coach_id", me.id).maybeSingle();
          allowed = !!c;
        }
        if (target.role === "admin" && me.role !== "admin") allowed = false;
        if (!allowed) return fail("Only the team leader or this client's coach can reset this password.", 403);
        if (String(b.password ?? "").length < 8) return fail("Password needs at least 8 characters.");
        const { error } = await admin.auth.admin.updateUserById(target.id, { password: b.password });
        if (error) return fail("Could not change the password: " + error.message, 500);
        return json({ ok: true });
      }
      default:
        return fail("Unknown action.");
    }
  } catch (e) {
    return fail((e as Error).message || "Something went wrong.", 400);
  }
});
