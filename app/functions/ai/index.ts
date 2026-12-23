// Edge function `ai` (verify_jwt true). Actions: omron (read Omron screen photos), plate (ST plate check on a meal post).
// Source kept here for reference; deployed with the Supabase MCP deploy_edge_function.
import { createClient } from "npm:@supabase/supabase-js@2";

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
const MODELS = ["gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-3.8-flash"];
const FIELDS = ["weight", "body_fat", "visceral", "bmi", "bmr", "body_age", "muscle"];
const FIELD_HELP: Record<string, string> = {
  weight: "body weight in kg (for example 72.4)",
  body_fat: "body fat percentage (for example 36.1)",
  visceral: "visceral fat level, a whole number (for example 9)",
  bmi: "BMI (for example 28.3)",
  bmr: "resting metabolism in kcal, a whole number (for example 1398)",
  body_age: "body age in years, a whole number (for example 47)",
  muscle: "skeletal muscle percentage (for example 24.1)",
};

function b64(bytes: Uint8Array) {
  let s = ""; const n = 0x8000;
  for (let i = 0; i < bytes.length; i += n) s += String.fromCharCode(...bytes.subarray(i, i + n));
  return btoa(s);
}

async function geminiKey() {
  const { data, error } = await admin.from("app_secrets").select("value").eq("name", "GEMINI_KEY").maybeSingle();
  if (error || !data?.value) throw new Error("The AI key is not set up on the server.");
  return data.value as string;
}

async function gemini(key: string, prompt: string, img: { mime: string; data: string }, schema: unknown) {
  const body = {
    contents: [{ role: "user", parts: [{ text: prompt }, { inline_data: { mime_type: img.mime, data: img.data } }] }],
    generationConfig: { responseMimeType: "application/json", responseSchema: schema },
  };
  const errs: string[] = [];
  for (const model of MODELS) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { errs.push(`${model}: ${j?.error?.message || res.status}`); continue; }
      const text = j?.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? "").join("") ?? "";
      if (!text) { errs.push(`${model}: empty answer${j?.promptFeedback?.blockReason ? " (" + j.promptFeedback.blockReason + ")" : ""}`); continue; }
      return JSON.parse(text.replace(/^```json\s*|\s*```$/g, ""));
    } catch (e) { errs.push(`${model}: ${(e as Error).message}`); }
  }
  throw new Error("The AI could not answer (" + errs.map((x) => x.slice(0, 120)).join("; ") + ")");
}

async function loadImage(path: string, clientId: string) {
  if (!path || path.includes("..") || !path.startsWith(clientId + "/")) throw new Error("That photo does not belong to this client.");
  const { data, error } = await admin.storage.from("photos").download(path);
  if (error || !data) throw new Error("Could not download the photo: " + (error?.message || "not found"));
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (bytes.length > 8_000_000) throw new Error("The photo is too large to read.");
  return { mime: data.type && data.type.startsWith("image/") ? data.type : "image/jpeg", data: b64(bytes) };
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
  if (!u?.user) return fail("Your session has expired. Please sign in again.", 401);

  try {
    if (b.action === "omron") {
      let clientId = String(b.client_id ?? "");
      if (!clientId && b.review_id) {
        const { data: r } = await admin.from("reviews").select("client_id").eq("id", String(b.review_id)).maybeSingle();
        clientId = r?.client_id ?? "";
      }
      if (!clientId) return fail("Missing client.");
      const { data: ok } = await userSb.rpc("can_coach_client", { cid: clientId });
      if (ok !== true) return fail("You are not this client's coach.", 403);
      const items: { path: string; field?: string }[] = Array.isArray(b.photo_paths)
        ? b.photo_paths.map((p: any) => (typeof p === "string" ? { path: p } : { path: String(p.path ?? ""), field: p.field }))
        : b.path ? [{ path: String(b.path), field: b.field }] : [];
      if (!items.length) return fail("No photo to read.");
      if (items.length > 8) return fail("Too many photos at once.");
      const key = await geminiKey();
      const results = [];
      for (const it of items) {
        try {
          const hint = it.field && FIELDS.includes(it.field) ? it.field : (items.length === 1 && b.field && FIELDS.includes(b.field) ? b.field : "");
          const img = await loadImage(it.path, clientId);
          const prompt = "This is a photo of an Omron body composition monitor screen. Read the main number shown on the screen and say which measurement it is. " +
            "Measurements: " + FIELDS.map((f) => `${f} = ${FIELD_HELP[f]}`).join("; ") + ". " +
            (hint ? `The person expects this to be the ${hint} screen; if the screen clearly shows a different measurement, report the one you really see. ` : "") +
            "Return strict JSON: {\"field\": one of the measurement keys, \"value\": number, \"confidence\": number from 0 to 1}. " +
            "If no Omron number is readable, return {\"field\": null, \"value\": null, \"confidence\": 0}.";
          const schema = { type: "OBJECT", properties: { field: { type: "STRING", nullable: true }, value: { type: "NUMBER", nullable: true }, confidence: { type: "NUMBER" } }, required: ["field", "value", "confidence"] };
          const out = await gemini(key, prompt, img, schema);
          const value = typeof out.value === "number" && isFinite(out.value) ? out.value : null;
          const field = FIELDS.includes(out.field) ? out.field : (hint || null);
          if (value === null) results.push({ path: it.path, field: field, value: null, confidence: 0, error: "No number was readable on this photo." });
          else results.push({ path: it.path, field, value, confidence: Math.max(0, Math.min(1, Number(out.confidence) || 0)) });
        } catch (e) { results.push({ path: it.path, field: it.field ?? null, value: null, confidence: 0, error: (e as Error).message }); }
      }
      const first = results[0];
      if (results.length === 1 && first.error) return fail(first.error, 422);
      return json({ field: first.field, value: first.value, confidence: first.confidence, results });
    }

    if (b.action === "plate") {
      const { data: post } = await admin.from("posts").select("id, client_id, photo_path, kind").eq("id", String(b.post_id ?? "")).maybeSingle();
      if (!post) return fail("This post was not found.", 404);
      const { data: ok } = await userSb.rpc("can_see_client", { cid: post.client_id });
      if (ok !== true) return fail("You do not have access to this post.", 403);
      if (!post.photo_path) return fail("This post has no photo to check.");
      const key = await geminiKey();
      const img = await loadImage(post.photo_path, post.client_id);
      const prompt = "You are looking at a meal photo. The ST plate rule is 50% protein : 30% vegetables : 20% carbs. " +
        "Estimate what share of the plate (by visible area) is protein, vegetables and carbs (rice, noodles, bread, potato, fruit count as carbs). The three numbers must be whole numbers that sum to 100. " +
        "Also write `tip`: ONE short sentence in plain English that describes this plate against the 50:30:20 rule, and if you see them, gently mentions foods to avoid such as anything fried in flour batter, coconut milk, or mayonnaise. " +
        "This is an automatic guess: use a neutral voice about the plate, never speak as a coach or a person (no \"I\", no \"we\", no praise from someone). No emoji. Do not mention calories. " +
        "If the photo is not a meal, return protein 0, veg 0, carbs 0 and a tip asking for a clearer meal photo. Return strict JSON {\"protein\":int,\"veg\":int,\"carbs\":int,\"tip\":string}.";
      const schema = { type: "OBJECT", properties: { protein: { type: "INTEGER" }, veg: { type: "INTEGER" }, carbs: { type: "INTEGER" }, tip: { type: "STRING" } }, required: ["protein", "veg", "carbs", "tip"] };
      const out = await gemini(key, prompt, img, schema);
      let p = Math.max(0, Math.round(Number(out.protein) || 0)), v = Math.max(0, Math.round(Number(out.veg) || 0)), c = Math.max(0, Math.round(Number(out.carbs) || 0));
      const sum = p + v + c;
      if (sum <= 0) return fail("The AI could not see a meal on this photo.", 422);
      if (sum !== 100) { p = Math.round((p / sum) * 100); v = Math.round((v / sum) * 100); c = 100 - p - v; }
      const plate = { protein: p, veg: v, carbs: c, tip: String(out.tip ?? "").slice(0, 300), checked_at: new Date().toISOString() };
      const { error } = await admin.from("posts").update({ plate }).eq("id", post.id);
      if (error) return fail("Could not save the plate check: " + error.message, 500);
      return json({ plate });
    }
    return fail("Unknown action.");
  } catch (e) {
    return fail((e as Error).message || "Something went wrong.", 500);
  }
});
