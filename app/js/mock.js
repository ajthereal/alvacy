/* mock.js - fake in-memory backend used ONLY when the page is opened with ?mock=1 (for testing the UI
   without Supabase). Add &as=coach or &as=client to start signed in. api.js imports this file lazily,
   so in normal use it is never downloaded or run. Demo logins: coach@test.com / client@test.com, password test1234. */
const uid = () => 'id-' + Math.random().toString(36).slice(2, 10);
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d; };
const dstr = (n) => ymd(daysAgo(n));
const iso = (n, h = 12) => { const d = daysAgo(n); d.setHours(h, 5, 0, 0); return d.toISOString(); };

const db = {
  teams: [{ id: 't1', name: 'Team AJ', leader_id: 'u-coach', join_code: 'teamaj26' }],
  profiles: [
    { id: 'u-coach', full_name: 'AJ Jonathan', role: 'coach', team_id: 't1', phone: '0817 0241 185' },
    { id: 'u-coach2', full_name: 'Lucky Melita', role: 'coach', team_id: 't1', phone: '0812 555 0101' },
    { id: 'u-rina', full_name: 'Rina Kusuma', role: 'client', team_id: 't1', phone: '0812 111 2222' },
  ],
  users: [
    { id: 'u-coach', email: 'coach@test.com', password: 'test1234' },
    { id: 'u-coach2', email: 'lucky@test.com', password: 'test1234' },
    { id: 'u-rina', email: 'client@test.com', password: 'test1234' },
  ],
  clients: [
    { id: 'c1', team_id: 't1', main_coach_id: 'u-coach', user_id: 'u-rina', full_name: 'Rina Kusuma', phone: '0812 111 2222', sex: 'female', birth_year: 1988, height_cm: 160, start_date: dstr(17), status: 'active', plan: { duo: true, reset: false, omega: false, cold_water: true }, invite_token: 'tok-rina', consent_at: iso(17) },
    { id: 'c2', team_id: 't1', main_coach_id: 'u-coach', user_id: 'u-dimas', full_name: 'Dimas Pratama', phone: '0813 222 3333', sex: 'male', birth_year: 1990, height_cm: 172, start_date: dstr(6), status: 'active', plan: {}, invite_token: 'tok-dimas', consent_at: iso(6) },
    { id: 'c3', team_id: 't1', main_coach_id: 'u-coach', user_id: null, full_name: 'Sari Wulandari', phone: '', sex: 'female', birth_year: 1984, height_cm: 158, start_date: dstr(32), status: 'active', plan: {}, invite_token: 'tok-sari' },
    { id: 'c4', team_id: 't1', main_coach_id: 'u-coach', user_id: 'u-budi', full_name: 'Budi Santoso', phone: '0815 444 5555', sex: 'male', birth_year: 1979, height_cm: 170, start_date: dstr(40), status: 'active', plan: { omega: true }, invite_token: 'tok-budi', consent_at: iso(40) },
    { id: 'c5', team_id: 't1', main_coach_id: 'u-coach2', user_id: 'u-yoh', full_name: 'Yohana Siregar', phone: '0816 666 7777', sex: 'female', birth_year: 1992, height_cm: 163, start_date: dstr(95), status: 'active', plan: {}, invite_token: 'tok-yoh', consent_at: iso(95) },
  ],
  client_helpers: [{ client_id: 'c1', coach_id: 'u-coach2' }],
  reviews: [], posts: [], photos: [], comments: [], reactions: [], checklist: [],
};
const rv = (client_id, kind, status, d, o) => db.reviews.push({ id: uid(), client_id, kind, status, review_date: dstr(d), created_by: 'u-coach', created_at: iso(d), note: null, ...o });
rv('c1', 'kickstart', 'done', 17, { weight: 72.4, body_fat: 36.1, visceral: 9, bmi: 28.3, bmr: 1398, body_age: 47, muscle: 24.1, antioxidant: 28000, waist_p5: 92, navel: 96, hips_m5: 101, hips_m10: 104, arm: 31, thigh: 59, calf: 37, note: 'Great start. Protein first at every meal.' });
rv('c1', 'day7', 'done', 10, { weight: 70.9, body_fat: 35.2, visceral: 9, bmi: 27.7, bmr: 1392, body_age: 46, muscle: 24.3, navel: 94, waist_p5: 90, arm: 30.5, note: 'Water is on point.' });
rv('c1', 'review', 'planned', -2, {});
rv('c2', 'kickstart', 'done', 6, { weight: 88.1, body_fat: 29.5, visceral: 12, bmi: 29.8, bmr: 1700, body_age: 44, muscle: 31, navel: 102 });
rv('c3', 'kickstart', 'done', 32, { weight: 66.0, body_fat: 38, navel: 90 });
rv('c4', 'kickstart', 'done', 40, { weight: 95.0, body_fat: 31, navel: 108 });
rv('c4', 'review', 'done', 27, { weight: 93.0, body_fat: 30.5, navel: 106 });
rv('c4', 'review', 'done', 14, { weight: 93.4, body_fat: 30.4, navel: 106 });
rv('c4', 'review', 'done', 1, { weight: 93.6, body_fat: 30.4, navel: 106 });
rv('c5', 'kickstart', 'done', 95, { weight: 80, body_fat: 40, navel: 98 });
rv('c5', 'review', 'done', 60, { weight: 72, body_fat: 36, navel: 90 });
db.reviews.filter((r) => r.client_id === 'c1' && r.status === 'done').forEach((r, i) => {
  ['front', 'back', 'left', 'right', ...(i === 0 ? ['modest_front', 'omron_weight', 'omron_body_fat'] : [])].forEach((k) => db.photos.push({ id: uid(), client_id: 'c1', review_id: r.id, kind: k, path: `c1/${r.id}-${k}.jpg`, created_at: r.created_at }));
});
const post = (client_id, n, slot, caption, h) => { const id = uid(); db.posts.push({ id, client_id, author_id: 'u-rina', kind: 'meal', slot, photo_path: `${client_id}/${id}.jpg`, caption, created_at: iso(n, h), plate: null }); return id; };
const p1 = post('c1', 0, 'breakfast', 'Eggs and tempe', 8);
const p2 = post('c1', 1, 'lunch', 'Nasi padang, plate method', 13);
post('c1', 2, 'dinner', '', 19);
post('c4', 4, 'lunch', 'Soto ayam', 12);
db.comments.push({ id: uid(), client_id: 'c1', post_id: p2, author_id: 'u-coach', body: 'Great protein portion. Add one open hand of vegetables tonight.', created_at: iso(1, 14) });
db.reactions.push({ id: uid(), client_id: 'c1', post_id: p2, author_id: 'u-coach', kind: 'heart', created_at: iso(1, 14) });
db.reactions.push({ id: uid(), client_id: 'c1', post_id: p2, author_id: 'u-coach2', kind: 'fire', created_at: iso(1, 15) });

let session = null;
const params = new URLSearchParams(location.search);
if (params.get('as') === 'coach') session = { user: { id: 'u-coach' } };
if (params.get('as') === 'coach2') session = { user: { id: 'u-coach2' } };
if (params.get('as') === 'client') session = { user: { id: 'u-rina' } };

const keyOf = { checklist: ['client_id', 'day', 'item'] };
class Q {
  constructor(t) { this.t = t; this.f = []; this.op = 'select'; this.ord = null; this.lim = null; this.rng = null; this.one = null; this.ret = false; }
  select() { if (this.op !== 'select') this.ret = true; return this; }
  insert(r) { this.op = 'insert'; this.payload = r; return this; }
  update(r) { this.op = 'update'; this.payload = r; return this; }
  upsert(r) { this.op = 'upsert'; this.payload = r; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(c, v) { this.f.push((r) => r[c] === v); return this; }
  in(c, a) { this.f.push((r) => a.includes(r[c])); return this; }
  gte(c, v) { this.f.push((r) => r[c] >= v); return this; }
  order(c, o = {}) { (this.ord = this.ord || []).push([c, o.ascending !== false]); return this; }
  limit(n) { this.lim = n; return this; }
  range(from, to) { this.rng = [from, to]; return this; }
  single() { this.one = 'single'; return this; }
  maybeSingle() { this.one = 'maybe'; return this; }
  then(res, rej) { return Promise.resolve().then(() => this.run()).then(res, rej); }
  run() {
    const rows = db[this.t]; const match = (r) => this.f.every((fn) => fn(r));
    let out = [];
    try {
      if (this.op === 'insert' || this.op === 'upsert') {
        const list = Array.isArray(this.payload) ? this.payload : [this.payload];
        list.forEach((p) => {
          const r = { ...p };
          if (this.op === 'upsert' && keyOf[this.t]) { const ex = rows.find((x) => keyOf[this.t].every((k) => x[k] === r[k])); if (ex) { Object.assign(ex, r); out.push(ex); return; } }
          if (this.t !== 'checklist') r.id = r.id || uid();
          r.created_at = r.created_at || new Date().toISOString();
          if (this.t === 'clients') { r.invite_token = 'tok-' + uid(); r.user_id = null; }
          if ((this.t === 'posts' || this.t === 'comments') && !r.author_id) r.author_id = session?.user.id;
          if (this.t === 'reactions' && rows.some((x) => x.post_id === r.post_id && x.author_id === r.author_id && x.kind === r.kind)) throw new Error('duplicate key value violates unique constraint');
          rows.push(r); out.push(r);
        });
      } else if (this.op === 'update') {
        rows.filter(match).forEach((r) => { Object.assign(r, this.payload); out.push(r); });
      } else if (this.op === 'delete') {
        for (let i = rows.length - 1; i >= 0; i--) if (match(rows[i])) rows.splice(i, 1);
      } else {
        out = rows.filter(match);
        if (this.ord) out = [...out].sort((a, b) => { for (const [c, asc] of this.ord) { const x = a[c] ?? '', y = b[c] ?? ''; if (x !== y) return (x > y ? 1 : -1) * (asc ? 1 : -1); } return 0; });
        if (this.rng) out = out.slice(this.rng[0], this.rng[1] + 1);
        if (this.lim) out = out.slice(0, this.lim);
      }
    } catch (e) { return { data: null, error: { message: e.message } }; }
    out = out.map((r) => JSON.parse(JSON.stringify(r)));
    if (this.op === 'delete' || (this.op !== 'select' && !this.ret)) return { data: null, error: null };
    if (this.one === 'single') return out.length === 1 ? { data: out[0], error: null } : { data: null, error: { message: 'No row found (or no access).' } };
    if (this.one === 'maybe') return { data: out[0] || null, error: null };
    return { data: out, error: null };
  }
}
const files = {};
const svgFor = (path) => { const h = [...path].reduce((a, c) => a + c.charCodeAt(0), 0) % 360; return 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="500"><rect width="400" height="500" fill="hsl(${h},35%,80%)"/><circle cx="200" cy="230" r="90" fill="hsl(${h},40%,65%)"/></svg>`); };
export function createMock() {
  const listeners = [];
  return {
    from: (t) => new Q(t),
    auth: {
      async signInWithPassword({ email, password }) {
        const u = db.users.find((x) => x.email === email && x.password === password);
        if (!u) return { data: null, error: { message: 'Invalid login credentials' } };
        session = { user: { id: u.id }, access_token: 'mock' };
        return { data: { session }, error: null };
      },
      async getSession() { return { data: { session: session && { ...session, access_token: 'mock' } } }; },
      async signOut() { session = null; listeners.forEach((l) => l('SIGNED_OUT')); return { error: null }; },
      onAuthStateChange(cb) { listeners.push(cb); return { data: { subscription: { unsubscribe() {} } } }; },
    },
    storage: { from: () => ({
      async upload(path, blob) { files[path] = URL.createObjectURL(blob); return { data: { path }, error: null }; },
      async createSignedUrls(paths) { return { data: paths.map((p) => ({ path: p, signedUrl: files[p] || svgFor(p) })), error: null }; },
    }) },
  };
}
// mock: only Rina has notifications on
export const clientsWithoutPush = () => db.clients.filter((c) => c.id !== 'c1').map((c) => c.id);
export async function account(b) {
  const fail = (m) => { throw new Error(m); };
  const checkPw = () => { if (String(b.password ?? '').length < 8) fail('Password needs at least 8 characters.'); };
  if (b.action === 'invite_info') {
    const c = db.clients.find((x) => x.invite_token === b.invite_token && !x.user_id) || fail('This invite link is not valid any more. Ask your coach for a new one.');
    return { ok: true, client_name: c.full_name, coach_name: db.profiles.find((p) => p.id === c.main_coach_id)?.full_name || 'your coach' };
  }
  if (b.action === 'claim_client') {
    const c = db.clients.find((x) => x.invite_token === b.invite_token && !x.user_id) || fail('This invite link is not valid any more.');
    if (db.users.some((u) => u.email === b.email)) fail('That email is already used by another account.');
    checkPw();
    const id = uid(); db.users.push({ id, email: b.email, password: b.password });
    db.profiles.push({ id, full_name: c.full_name, role: 'client', team_id: c.team_id }); c.user_id = id; c.consent_at = new Date().toISOString();
    return { ok: true };
  }
  if (b.action === 'register_coach') {
    const t = db.teams.find((x) => x.join_code === b.join_code) || fail('That team code was not found. Check it with your team leader.');
    checkPw();
    const id = uid(); db.users.push({ id, email: b.email, password: b.password });
    db.profiles.push({ id, full_name: b.full_name, role: 'coach', team_id: t.id, phone: b.phone }); return { ok: true };
  }
  if (b.action === 'new_invite') { const c = db.clients.find((x) => x.id === b.client_id); c.invite_token = 'tok-' + uid(); return { ok: true, invite_token: c.invite_token }; }
  if (b.action === 'set_password') { const u = db.users.find((x) => x.id === b.user_id) || fail('User not found.'); checkPw(); u.password = b.password; return { ok: true }; }
  fail('Unknown action.');
}

// Edge functions `ai` and `notify`. Test switches: &aifail=1 makes every AI call fail; calls are logged in window.__calls.
export async function fn(name, b) {
  (window.__calls = window.__calls || []).push({ name, ...b });
  await new Promise((r) => setTimeout(r, 400));
  if (name === 'notify') return { sent: 0, note: 'mock' };
  if (new URLSearchParams(location.search).get('aifail') === '1') throw new Error('The AI could not answer (mock failure)');
  const demo = { weight: 71.2, body_fat: 34.8, visceral: 8, bmi: 27.8, bmr: 1385, body_age: 45, muscle: 24.9 };
  if (name === 'ai' && b.action === 'omron') {
    const one = (p, f) => ({ path: p, field: f, value: demo[f] ?? null, confidence: 0.93 });
    if (b.photo_paths) return { results: b.photo_paths.map((x) => one(x.path, x.field)) };
    return { ...one(b.path, b.field), results: [one(b.path, b.field)] };
  }
  if (name === 'ai' && b.action === 'plate') {
    const p = db.posts.find((x) => x.id === b.post_id); if (!p) throw new Error('This post was not found.');
    p.plate = { protein: 35, veg: 25, carbs: 40, tip: 'Nice plate. Try a bigger share of protein and vegetables, and keep the rice to about a fifth.' };
    return { plate: p.plate };
  }
  throw new Error('Unknown action.');
}
