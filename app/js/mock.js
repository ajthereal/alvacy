/* mock.js - fake in-memory backend used ONLY when the page is opened with ?mock=1 (for testing the UI
   without Supabase). api.js imports this file lazily, so in normal use it is never downloaded or run.
   It follows the database rules of sql/2026-12-24-coach-tracking-and-privacy.sql for who sees and writes what.
   &as=coach      AJ: admin, leader of Team AJ, has a private own record
   &as=coach2     Lucky: has an own record shared with the team leader; leads Lala (coach_uplines)
   &as=newcoach   Lala: no own record yet; coaches Pak Hendra, who is on paper only (Book 3, page 12)
   &as=client     Rina          &as=newclient   joined today, nothing logged
   &as=dimas      kickstart due &as=maya        lifestyle
   &as=lifeclient Nina, lifestyle from the start with her own product switches
   Demo logins: coach@test.com / client@test.com, password test1234. &aifail=1 fails AI calls, &dbfail=<table> fails that table. */
import { buildChecklist } from './plan.js?v=6';

const uid = () => 'id-' + Math.random().toString(36).slice(2, 10);
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d; };
const dstr = (n) => ymd(daysAgo(n));
const iso = (n, h = 12) => { const d = daysAgo(n); d.setHours(h, 5, 0, 0); return d.toISOString(); };

const db = {
  teams: [
    { id: 't1', name: 'Team AJ', leader_id: 'u-coach', join_code: 'teamaj26' },
    { id: 't2', name: 'Team Bandung', leader_id: 'u-bdg', join_code: 'bandung26' },
  ],
  profiles: [
    { id: 'u-coach', full_name: 'AJ Jonathan', role: 'admin', team_id: 't1', phone: '0817 0241 185', avatar_path: '/images/coach-aj-face.jpg' },
    { id: 'u-coach2', full_name: 'Lucky Melita', role: 'coach', team_id: 't1', phone: '0812 555 0101', avatar_path: '/images/coach-lucky-face.jpg' },
    { id: 'u-coach3', full_name: 'Lala Putri', role: 'coach', team_id: 't1', phone: '0812 555 0202', avatar_path: '/images/coach-lala-face.jpg' },
    { id: 'u-bdg', full_name: 'Ko Jevon Hartono', role: 'coach', team_id: 't2', phone: '0812 555 0303' },
    { id: 'u-rina', full_name: 'Rina Kusuma', role: 'client', team_id: 't1', phone: '0812 111 2222' },
  ],
  users: [
    { id: 'u-coach', email: 'coach@test.com', password: 'test1234' },
    { id: 'u-coach2', email: 'lucky@test.com', password: 'test1234' },
    { id: 'u-coach3', email: 'lala@test.com', password: 'test1234' },
    { id: 'u-rina', email: 'client@test.com', password: 'test1234' },
  ],
  clients: [], client_helpers: [{ client_id: 'c1', coach_id: 'u-coach2' }], coach_uplines: [{ coach_id: 'u-coach3', leader_id: 'u-coach2' }],
  reviews: [], posts: [], photos: [], comments: [], reactions: [], checklist: [],
};
const params = new URLSearchParams(location.search);
const as = params.get('as');

const client = (id, coach, user, name, started, o = {}) => {
  db.clients.push({ id, team_id: 't1', main_coach_id: coach, user_id: user, full_name: name, phone: '0812 000 1111', sex: 'female', birth_year: 1990, height_cm: 162, start_date: dstr(started), status: 'active', plan: {}, invite_token: 'tok-' + id, is_self: false, share_with_leader: false, consent_at: user ? iso(started) : null, ...o });
  if (user && !db.profiles.some((p) => p.id === user)) db.profiles.push({ id: user, full_name: name, role: 'client', team_id: o.team_id || 't1' });
};
client('c1', 'u-coach', 'u-rina', 'Rina Kusuma', 17, { phone: '0812 111 2222', birth_year: 1988, height_cm: 160, plan: { duo: true, cold_water: true } });
client('c2', 'u-coach', 'u-dimas', 'Dimas Pratama', 6, { sex: 'male', height_cm: 172 });
client('c3', 'u-coach', null, 'Sari Wulandari', 4, { phone: '0813 777 8888' });
client('c4', 'u-coach', 'u-budi', 'Budi Santoso', 40, { sex: 'male', birth_year: 1979, height_cm: 170, plan: { omega: true } });
client('c5', 'u-coach2', 'u-yoh', 'Yohana Siregar', 95);
client('c6', 'u-coach', 'u-dewi', 'Ibu Dewi Lestari', 12);
client('c7', 'u-coach', 'u-maya', 'Maya Tan', 130, { status: 'lifestyle', plan: { omega: true, next_reorder: dstr(-10) } });
client('c10', 'u-coach', 'u-nina', 'Nina Hartati', 3, { status: 'lifestyle', plan: { life_lifepak: true, life_yspan: true, life_shake: true, life_omega: false, life_r2: false, life_reset: false, next_reorder: dstr(-27) } });
client('s1', 'u-coach', 'u-coach', 'AJ Jonathan', 60, { sex: 'male', height_cm: 174, status: 'lifestyle', is_self: true, plan: { mode: 'lifestyle', omega: true, duo: false, reset: false, remind: false } });
client('s2', 'u-coach2', 'u-coach2', 'Lucky Melita', 20, { is_self: true, share_with_leader: true, plan: { mode: 'program', cold_water: true, remind: true } });
client('c9', 'u-bdg', 'u-other', 'Sinta Maharani', 9, { team_id: 't2' });
client('c11', 'u-coach3', null, 'Pak Hendra Wijaya', 22, { sex: 'male', birth_year: 1971, height_cm: 168, plan: { paper: true, book_no: '3', book_page: '12' } });
db.users.push({ id: 'u-dimas', email: 'dimas@test.com', password: 'test1234' }, { id: 'u-maya', email: 'maya@test.com', password: 'test1234' }, { id: 'u-nina', email: 'nina@test.com', password: 'test1234' });
if (as === 'newclient') { client('c8', 'u-coach', 'u-new', 'Kak Putri Anggraini', 0); db.users.push({ id: 'u-new', email: 'new@test.com', password: 'test1234' }); }

const rv = (client_id, kind, status, d, o) => db.reviews.push({ id: uid(), client_id, kind, status, review_date: dstr(d), created_by: 'u-coach', created_at: iso(d), note: null, ...o });
rv('c1', 'kickstart', 'done', 17, { weight: 72.4, body_fat: 36.1, visceral: 9, bmi: 28.3, bmr: 1398, body_age: 47, muscle: 24.1, antioxidant: 28000, waist_p5: 92, navel: 96, hips_m5: 101, hips_m10: 104, arm: 31, thigh: 59, calf: 37, note: 'Great start. Protein first at every meal.' });
rv('c1', 'day7', 'done', 10, { weight: 70.9, body_fat: 35.2, visceral: 9, bmi: 27.7, bmr: 1392, body_age: 46, muscle: 24.3, navel: 94, waist_p5: 90, arm: 30.5, note: 'Water is on point. This week, greens at lunch every day, and TrimShake before 5.' });
rv('c1', 'self', 'done', 3, { weight: 70.4, navel: 93, created_by: 'u-rina' });
rv('c1', 'review', 'planned', -2, {});
rv('c4', 'kickstart', 'done', 40, { weight: 95.0, body_fat: 31, navel: 108 });
rv('c4', 'review', 'done', 27, { weight: 93.0, body_fat: 30.5, navel: 106 });
rv('c4', 'review', 'done', 14, { weight: 93.4, body_fat: 30.4, navel: 106 });
rv('c4', 'review', 'done', 1, { weight: 93.6, body_fat: 30.4, navel: 106 });
rv('c5', 'kickstart', 'done', 95, { weight: 80, body_fat: 40, navel: 98 });
rv('c5', 'review', 'done', 60, { weight: 72, body_fat: 36, navel: 90 });
rv('c6', 'kickstart', 'done', 12, { weight: 68.2, body_fat: 37, navel: 91 });
rv('c7', 'kickstart', 'done', 130, { weight: 70, body_fat: 35, navel: 90 });
rv('c7', 'close', 'done', 41, { weight: 61.5, body_fat: 28, navel: 78 });
[[56, 70.1, 20.6, 34.4, 8, 83, 37, 23.2, 1560, 26000], [35, 69.8, 20.1, 34.8, 8, 82, 36, 23.1, 1562, 27000], [22, 69.2, 19.7, 34.9, 7, 81.5, 35, 22.9, 1558, 27500], [8, 68.9, 19.4, 35.1, 7, 81, 34, 22.8, 1555, 28000]].forEach(([d, weight, body_fat, muscle, visceral, navel, body_age, bmi, bmr, antioxidant]) => rv('s1', 'self', 'done', d, { weight, body_fat, muscle, visceral, navel, body_age, bmi, bmr, antioxidant }));
// two of AJ's own readings have body photos, so Compare has something to show
db.reviews.filter((r) => r.client_id === 's1' && (r.review_date === dstr(56) || r.review_date === dstr(8))).forEach((r) => {
  ['front', 'back', 'left', 'right'].forEach((k) => db.photos.push({ id: uid(), client_id: 's1', review_id: r.id, kind: k, path: `s1/${r.id}-${k}.jpg`, created_by: 'u-coach', created_at: r.created_at }));
});
rv('c11', 'kickstart', 'done', 22, { weight: 88.4, body_fat: 31.2, muscle: 27.1, visceral: 13, bmi: 31.3, bmr: 1702, body_age: 61, navel: 104, created_by: 'u-coach3' });
rv('c11', 'day7', 'done', 15, { weight: 86.9, body_fat: 30.6, muscle: 27.4, navel: 102, created_by: 'u-coach3' });
rv('s2', 'kickstart', 'done', 20, { weight: 64.5, body_fat: 31, muscle: 26, navel: 80, created_by: 'u-coach2' });
rv('s2', 'self', 'done', 6, { weight: 63.1, navel: 78, created_by: 'u-coach2' });
db.reviews.filter((r) => r.client_id === 'c1' && r.status === 'done' && r.kind !== 'self').forEach((r, i) => {
  ['front', 'back', 'left', 'right', ...(i === 0 ? ['modest_front', 'omron_weight', 'omron_body_fat'] : [])].forEach((k) => db.photos.push({ id: uid(), client_id: 'c1', review_id: r.id, kind: k, path: `c1/${r.id}-${k}.jpg`, created_by: 'u-coach', created_at: r.created_at }));
});

const PLATES = {
  lunch: '<rect width="64" height="64" fill="#DDE7E4"/><circle cx="32" cy="32" r="26" fill="#fff"/><path d="M32 9a23 23 0 0 0 0 46z" fill="#C98B52"/><path d="M34 10a23 23 0 0 1 20 24L34 31z" fill="#4C9A6A"/><path d="M54 37a23 23 0 0 1-20 18V34z" fill="#FFF6DE"/>',
  breakfast: '<rect width="64" height="64" fill="#E9DFCF"/><circle cx="32" cy="32" r="25" fill="#fff"/><circle cx="25" cy="28" r="10" fill="#FFFDF6" stroke="#EFE6D2"/><circle cx="25" cy="28" r="4.5" fill="#F9B64B"/><rect x="32" y="33" width="17" height="9" rx="3" fill="#B9793F" transform="rotate(-14 40 37)"/><path d="M34 19q7-5 12 3-6 6-12-3z" fill="#4C9A6A"/>',
  dinner: '<rect width="64" height="64" fill="#E6E1EE"/><ellipse cx="32" cy="32" rx="27" ry="22" fill="#fff"/><path d="M12 30q12-13 27-2l8-6v15l-8-5q-15 9-27-2z" fill="#D98A5B"/><path d="M20 43q8-6 17 0-8 7-17 0z" fill="#4C9A6A"/><circle cx="44" cy="43" r="4.5" fill="#E2553D"/>',
  snack: '<rect width="64" height="64" fill="#F0E3D3"/><circle cx="32" cy="32" r="25" fill="#2B4A7A"/><circle cx="32" cy="32" r="20" fill="#FFF6DE"/><path d="M14 28q10-14 22-8L30 36z" fill="#4C9A6A"/><path d="M36 22q14 2 14 14l-16 2z" fill="#C98B52"/>',
};
const post = (client_id, n, slot, caption, h, plate = null) => {
  const id = uid(); const author_id = db.clients.find((c) => c.id === client_id).user_id;
  const photo_path = `${client_id}/${slot}-${id}.jpg`;
  db.posts.push({ id, client_id, author_id, kind: 'meal', slot, photo_path, caption, created_at: iso(n, h), plate });
  db.photos.push({ id: uid(), client_id, post_id: id, kind: 'meal', path: photo_path, created_by: author_id, created_at: iso(n, h) });
  return id;
};
const guess = (protein, veg, carbs, tip) => ({ protein, veg, carbs, tip });
const note = (client_id, post_id, author_id, body, n, h) => db.comments.push({ id: uid(), client_id, post_id, author_id, body, created_at: iso(n, h) });
const stick = (client_id, post_id, author_id, kind, n, h) => db.reactions.push({ id: uid(), client_id, post_id, author_id, kind, created_at: iso(n, h) });
// Rina: breakfast answered, today's lunch waiting
const r1 = post('c1', 0, 'breakfast', 'Eggs and tempe', 7, guess(60, 15, 25, 'Good protein, a bit low on greens.'));
note('c1', r1, 'u-coach', 'Great protein. Add greens at lunch.', 0, 8); stick('c1', r1, 'u-coach', 'protein', 0, 8);
post('c1', 0, 'lunch', 'Nasi padang, plate method', 12, guess(50, 30, 20, 'Half protein and good greens.'));
[1, 2, 3, 4, 5, 6].forEach((d) => {
  const b = post('c1', d, 'breakfast', '', 7, guess(55, 25, 20, 'A balanced plate.'));
  const l = post('c1', d, 'lunch', '', 12, guess(45, 30, 25, 'Good plate.'));
  stick('c1', b, 'u-coach', d % 2 ? 'greens' : 'clean_plate', d, 9);
  if (d === 1) { note('c1', l, 'u-coach', 'Great protein portion. Add one open hand of vegetables tonight.', 1, 14); stick('c1', l, 'u-coach', 'heart', 1, 14); stick('c1', l, 'u-coach2', 'fire', 1, 15); } else stick('c1', l, 'u-coach', 'proud', d, 13);
});
// Budi: low on greens, waiting
[0, 1, 2].forEach((d) => post('c4', d + 1, 'dinner', d ? '' : 'Soto ayam', 19, guess(35, 10, 55, 'Low on greens. Add a vegetable and less rice.')));
// Dimas: joined, logging, kickstart not done
[1, 2].forEach((d) => stick('c2', post('c2', d, 'breakfast', '', 7, guess(50, 20, 30, 'Add some greens.')), 'u-coach', 'water', d, 9));
// Dewi: silent for 5 days
stick('c6', post('c6', 5, 'lunch', '', 12, guess(40, 30, 30, 'Good greens.')), 'u-coach', 'greens', 5, 14);
stick('c7', post('c7', 1, 'lunch', '', 12, guess(45, 35, 20, 'A very good plate.')), 'u-coach', 'proud', 1, 14);
// Coaches' own meals
post('s1', 0, 'breakfast', '', 7, guess(55, 25, 20, 'A good start.'));
[1, 2].forEach((d) => { post('s1', d, 'lunch', '', 12, guess(45, 35, 20, 'Balanced.')); post('s1', d, 'dinner', '', 18, guess(50, 30, 20, 'Balanced.')); });
[0, 1, 2, 3].forEach((d) => { const p = post('s2', d, 'breakfast', '', 7, guess(50, 30, 20, 'Balanced.')); if (d) stick('s2', p, 'u-coach', 'proud', d, 10); });

// 7 days of ticks, using the real checklist rules
const tick = (client_id, days, keep = () => true) => {
  const c = db.clients.find((x) => x.id === client_id);
  days.forEach((d) => {
    if (dstr(d) < c.start_date) return;
    buildChecklist(c, dstr(d)).flatMap((g) => g.items).filter((x, i) => keep(x, i, d)).forEach((x) => db.checklist.push({ client_id, day: dstr(d), item: x.key, done: true }));
  });
};
tick('c1', [1, 2, 4, 5, 6]); tick('c1', [3], (x, i) => i > 0); tick('c1', [0], (x) => /^(morning|breakfast):/.test(x.key));
tick('c2', [1, 2, 3, 5], (x, i) => i % 3 !== 0); tick('c4', [0, 2, 3], (x, i) => i < 4); tick('c6', [5, 6]); tick('c7', [0, 1, 2, 3, 4, 5, 6]);
tick('c10', [1, 2]); tick('s1', [1, 2, 3]); tick('s2', [0, 1, 2, 3, 4]);

let session = null;
const START = { coach: 'u-coach', coach2: 'u-coach2', newcoach: 'u-coach3', client: 'u-rina', newclient: 'u-new', dimas: 'u-dimas', maya: 'u-maya', lifeclient: 'u-nina' };
if (START[as]) session = { user: { id: START[as] } };

// ----- who sees and writes what (same rules as the database) -----
const me = () => db.profiles.find((p) => p.id === session?.user.id);
const leads = (teamId) => db.teams.some((t) => t.id === teamId && t.leader_id === session?.user.id);
const helps = (cid) => db.client_helpers.some((h) => h.client_id === cid && h.coach_id === session?.user.id);
const canCoach = (c) => !!c && (c.main_coach_id === session?.user.id || helps(c.id) || (!c.is_self && leads(c.team_id)));
// coaches under me at every level, in my team (sql: downline_coach_ids)
function downline() {
  const out = new Set(); const my = me(); if (!my) return out;
  const sameTeam = (id) => db.profiles.some((p) => p.id === id && p.team_id === my.team_id && p.role !== 'client');
  let wave = [my.id];
  for (let i = 0; i < 12 && wave.length; i++) {
    wave = db.coach_uplines.filter((u) => wave.includes(u.leader_id) && sameTeam(u.coach_id) && !out.has(u.coach_id) && u.coach_id !== my.id).map((u) => u.coach_id);
    wave.forEach((id) => out.add(id));
  }
  return out;
}
const leadsCoach = (c) => !!c && !c.is_self && c.team_id === me()?.team_id && downline().has(c.main_coach_id);
const isPrivate = (c) => !!c && (canCoach(c) || c.user_id === session?.user.id);
const isVisible = (c) => isPrivate(c) || (!!c && c.is_self && c.share_with_leader && leads(c.team_id)) || leadsCoach(c);
const clientById = (id) => db.clients.find((c) => c.id === id);
function canSee(t, r) {
  if (t === 'clients') return isVisible(r);
  if (t === 'checklist') return isPrivate(clientById(r.client_id));
  if (t === 'photos') { const c = clientById(r.client_id); return isPrivate(c) || (['meal', 'book'].includes(r.kind) && isVisible(c)) || (leadsCoach(c) && !!(c.plan || {}).photos_leader); }
  if (t === 'coach_uplines') { const team = (id) => db.profiles.find((p) => p.id === id)?.team_id; return team(r.coach_id) === me()?.team_id && team(r.leader_id) === me()?.team_id; }
  if (t === 'profiles') return r.id === session?.user.id || (r.role !== 'client' && (r.team_id === me()?.team_id || me()?.role === 'admin')) || db.clients.some((c) => c.user_id === r.id && isVisible(c));
  if (t === 'teams') return r.id === me()?.team_id || me()?.role === 'admin';
  if (t === 'client_helpers') return isVisible(clientById(r.client_id));
  return r.client_id ? isVisible(clientById(r.client_id)) : true;
}
function canWrite(t, op, r) {
  const c = clientById(r.client_id);
  const mine = session?.user.id;
  if (t === 'clients') return op === 'insert' ? r.team_id === me()?.team_id : op === 'delete' ? r.main_coach_id === mine || (!r.is_self && leads(r.team_id)) : canCoach(r) || leadsCoach(r);
  if (t === 'coach_uplines') { const p = db.profiles.find((x) => x.id === r.coach_id); const l = db.profiles.find((x) => x.id === r.leader_id);
    return (me()?.role === 'admin' || leads(p?.team_id)) && !!p && (op === 'delete' || (!!l && l.team_id === p.team_id && l.id !== p.id)); }
  if (t === 'teams') return me()?.role === 'admin';
  if (t === 'profiles') return r.id === mine || me()?.role === 'admin';
  if (t === 'client_helpers') return canCoach(c);
  if (t === 'checklist') return isPrivate(c);
  if (t === 'photos') return op === 'insert' ? isPrivate(c) || (r.kind === 'book' && leadsCoach(c)) : op === 'delete' && (r.created_by === mine || canCoach(c));
  if (t === 'posts') return op === 'insert' ? isPrivate(c) && r.author_id === mine : op === 'update' ? r.author_id === mine : r.author_id === mine || canCoach(c);
  if (t === 'comments' || t === 'reactions') return op === 'insert' ? isVisible(c) && r.author_id === mine : r.author_id === mine;
  if (t === 'reviews') return canCoach(c) || (r.kind !== 'self' && leadsCoach(c)) || (r.kind === 'self' && (op === 'insert' ? c?.user_id === mine : r.created_by === mine));
  return true;
}
const DENIED = 'You do not have access to do that.';

const keyOf = { checklist: ['client_id', 'day', 'item'], coach_uplines: ['coach_id'] };
const CASCADE = { posts: [['comments', 'post_id'], ['reactions', 'post_id'], ['photos', 'post_id']], reviews: [['photos', 'review_id'], ['comments', 'review_id'], ['reactions', 'review_id']] };
class Q {
  constructor(t) { this.t = t; this.f = []; this.op = 'select'; this.ord = null; this.lim = null; this.rng = null; this.one = null; this.ret = false; }
  select() { if (this.op !== 'select') this.ret = true; return this; }
  insert(r) { this.op = 'insert'; this.payload = r; return this; }
  update(r) { this.op = 'update'; this.payload = r; return this; }
  upsert(r) { this.op = 'upsert'; this.payload = r; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(c, v) { this.f.push((r) => r[c] === v); return this; }
  neq(c, v) { this.f.push((r) => r[c] !== v); return this; }
  is(c, v) { this.f.push((r) => (r[c] ?? null) === v); return this; }
  in(c, a) { this.f.push((r) => a.includes(r[c])); return this; }
  gte(c, v) { this.f.push((r) => r[c] >= v); return this; }
  lte(c, v) { this.f.push((r) => r[c] <= v); return this; }
  order(c, o = {}) { (this.ord = this.ord || []).push([c, o.ascending !== false]); return this; }
  limit(n) { this.lim = n; return this; }
  range(from, to) { this.rng = [from, to]; return this; }
  single() { this.one = 'single'; return this; }
  maybeSingle() { this.one = 'maybe'; return this; }
  then(res, rej) { return Promise.resolve().then(() => this.run()).then(res, rej); }
  run() {
    const rows = db[this.t]; const match = (r) => canSee(this.t, r) && this.f.every((fn) => fn(r));
    let out = [];
    try {
      if (params.get('dbfail') === this.t) throw new Error('Something went wrong on the server (mock failure).');
      if (this.op === 'insert' || this.op === 'upsert') {
        const list = Array.isArray(this.payload) ? this.payload : [this.payload];
        list.forEach((p) => {
          const r = { ...p };
          if (this.t !== 'checklist' && this.t !== 'coach_uplines') r.id = r.id || uid();
          r.created_at = r.created_at || new Date().toISOString();
          if (this.t === 'clients') { r.invite_token = 'tok-' + uid(); r.user_id = null; r.is_self = false; r.share_with_leader = false; }
          if (['posts', 'comments', 'reactions'].includes(this.t) && !r.author_id) r.author_id = session?.user.id;
          if (!canWrite(this.t, 'insert', r)) throw new Error(DENIED);
          if (this.t === 'reviews') saneReview(r);
          if (this.op === 'upsert' && keyOf[this.t]) { const ex = rows.find((x) => keyOf[this.t].every((k) => x[k] === r[k])); if (ex) { Object.assign(ex, r); out.push(ex); return; } }
          if (this.t === 'reactions' && rows.some((x) => x.post_id === r.post_id && x.author_id === r.author_id && x.kind === r.kind)) throw new Error('duplicate key value violates unique constraint');
          if (this.t === 'teams' && rows.some((x) => x.join_code === r.join_code)) throw new Error('duplicate key value violates unique constraint');
          rows.push(r); out.push(r);
        });
      } else if (this.op === 'update') {
        rows.filter((r) => match(r) && canWrite(this.t, 'update', r)).forEach((r) => {
          if (this.t === 'reviews') saneReview({ ...r, ...this.payload });
          Object.assign(r, this.payload); out.push(r);
        });
      } else if (this.op === 'delete') {
        for (let i = rows.length - 1; i >= 0; i--) {
          if (!match(rows[i]) || !canWrite(this.t, 'delete', rows[i])) continue;
          const [gone] = rows.splice(i, 1); out.push(gone);
          (CASCADE[this.t] || []).forEach(([t, col]) => { db[t] = db[t].filter((x) => x[col] !== gone.id); });
        }
      } else {
        out = rows.filter(match);
        if (this.ord) out = [...out].sort((a, b) => { for (const [c, asc] of this.ord) { const x = a[c] ?? '', y = b[c] ?? ''; if (x !== y) return (x > y ? 1 : -1) * (asc ? 1 : -1); } return 0; });
        if (this.rng) out = out.slice(this.rng[0], this.rng[1] + 1);
        if (this.lim) out = out.slice(0, this.lim);
      }
    } catch (e) { return { data: null, error: { message: e.message } }; }
    out = out.map((r) => JSON.parse(JSON.stringify(r)));
    if (this.op !== 'select' && !this.ret) return { data: null, error: null };
    if (this.one === 'single') return out.length === 1 ? { data: out[0], error: null } : { data: null, error: { message: 'No row found (or no access).' } };
    if (this.one === 'maybe') return { data: out[0] || null, error: null };
    return { data: out, error: null };
  }
}
const RANGES = { weight: [20, 350], body_fat: [2, 75], visceral: [0, 60], bmi: [8, 90], bmr: [400, 6000], body_age: [5, 120], muscle: [3, 75], waist_p5: [20, 250], navel: [20, 250], hips_m5: [20, 250], hips_m10: [20, 250], arm: [8, 100], thigh: [15, 150], calf: [10, 100] };
function saneReview(r) {
  for (const [f, [lo, hi]] of Object.entries(RANGES)) if (r[f] !== null && r[f] !== undefined && !(r[f] >= lo && r[f] <= hi)) throw new Error('new row violates check constraint "reviews_sane_numbers"');
}
const files = {};
const svg = (body, w = 400, h = 500, vb = `0 0 ${w} ${h}`) => 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${vb}" preserveAspectRatio="xMidYMid slice">${body}</svg>`);
function svgFor(path) {
  const slot = /\/(breakfast|lunch|dinner|snack)-/.exec(path)?.[1];
  if (slot) return svg(PLATES[slot], 400, 400, '0 0 64 64');
  const h = [...path].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  return svg(`<rect width="400" height="500" fill="hsl(${h},35%,80%)"/><circle cx="200" cy="230" r="90" fill="hsl(${h},40%,65%)"/>`);
}
function rpc(name, a) {
  if (name === 'clients_without_push') return db.clients.filter((c) => !c.is_self && canCoach(c) && c.id !== 'c1').map((c) => c.id);
  if (name !== 'start_my_tracking') throw new Error('Unknown function.');
  const p = me();
  if (!p || p.role === 'client' || !p.team_id) throw new Error('Only a coach in a team can start their own tracking.');
  if (!['program', 'lifestyle', 'free'].includes(a.p_mode)) throw new Error('Choose one of the three options.');
  const old = db.clients.find((c) => c.user_id === p.id);
  if (old) return old.id;
  const id = uid();
  db.clients.push({ id, team_id: p.team_id, main_coach_id: p.id, user_id: p.id, full_name: p.full_name, phone: p.phone, start_date: dstr(0), status: a.p_mode === 'program' ? 'active' : 'lifestyle', plan: { mode: a.p_mode, duo: false, reset: false, omega: a.p_mode === 'lifestyle', cold_water: a.p_mode === 'program', remind: false }, invite_token: null, consent_at: new Date().toISOString(), is_self: true, share_with_leader: false, created_at: new Date().toISOString() });
  return id;
}
export function createMock() {
  const listeners = [];
  return {
    from: (t) => new Q(t),
    async rpc(name, a) { try { return { data: rpc(name, a), error: null }; } catch (e) { return { data: null, error: { message: e.message } }; } },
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
    storage: { from: (bucket) => ({
      async upload(path, blob) {
        if (params.get('dbfail') === 'storage') return { data: null, error: { message: 'Upload failed (mock)' } };
        if (bucket === 'avatars' && path.split('/')[0] !== session?.user.id) return { data: null, error: { message: DENIED } };
        files[`${bucket}/${path}`] = URL.createObjectURL(blob); return { data: { path }, error: null };
      },
      async createSignedUrls(paths) { return { data: paths.map((p) => ({ path: p, signedUrl: files[`${bucket}/${p}`] || svgFor(p) })), error: null }; },
      async remove(paths) { paths.forEach((p) => delete files[`${bucket}/${p}`]); return { data: [], error: null }; },
    }) },
  };
}
// mock: only Rina has notifications on
export const clientsWithoutPush = () => rpc('clients_without_push');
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
    db.profiles.push({ id, full_name: b.full_name, role: 'coach', team_id: t.id, phone: b.phone });
    if (!t.leader_id) t.leader_id = id;
    return { ok: true };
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
    // without a field the real reader says which screen it sees; the mock takes them in order
    const order = Object.keys(demo);
    const one = (p, f = order[(window.__reads = (window.__reads || 0) + 1) % order.length]) => ({ path: p, field: f, value: demo[f] ?? null, confidence: 0.93 });
    if (b.photo_paths) return { results: b.photo_paths.map((x) => one(x.path, x.field)) };
    return { ...one(b.path, b.field), results: [one(b.path, b.field)] };
  }
  if (name === 'ai' && b.action === 'book') {
    // a believable monitoring sheet: Day 0 to week 4 filled in, one number the reader was unsure of
    const c = db.clients.find((x) => x.id === b.client_id); if (!c || !canCoach(c) && !leadsCoach(c)) throw new Error('You are not this client\'s coach.');
    if (!String(b.path || '').startsWith(c.id + '/')) throw new Error('That photo does not belong to this client.');
    const start = b.start_date || c.start_date; const dm = (n) => { const d = new Date(start + 'T00:00:00'); d.setDate(d.getDate() + n * 7 + (n === 3 ? 1 : 0)); return `${d.getDate()}/${d.getMonth() + 1}`; };
    const base = [88.4, 86.9, 85.8, 85.1, 84.0];
    const shown = (n) => { const d = new Date(start + 'T00:00:00'); d.setDate(d.getDate() + n * 7); return ymd(d) <= dstr(0); };
    const weeks = base.filter((w, n) => shown(n)).map((w, n) => ({
      week: n, date: dm(n), weight: w, bmi: Math.round(w / 1.68 / 1.68 * 10) / 10, body_age: 61 - n, antioxidant: n % 2 ? null : 21000 + n * 2000,
      muscle: 27.1 + n * 0.2, body_fat: 31.2 - n * 0.6, visceral: 13 - (n > 2 ? 1 : 0), bmr: 1702 - n * 4,
      navel: 104 - n * 1.5, waist_p5: 101 - n, hips_m5: 106 - n, hips_m10: 108 - n, arm: 33 - n * 0.2, thigh: 58 - n * 0.4, calf: 38,
      confidence: n === 3 ? 0.55 : 0.92, unsure: n === 3 ? ['weight', 'navel'] : [] }));
    return { name: c.full_name, height_cm: c.height_cm, age: c.birth_year ? new Date().getFullYear() - c.birth_year : null, phone: c.phone, weeks };
  }
  if (name === 'ai' && b.action === 'plate') {
    const p = db.posts.find((x) => x.id === b.post_id); if (!p) throw new Error('This post was not found.');
    p.plate = { protein: 35, veg: 25, carbs: 40, tip: 'A bigger share of protein and greens would help, with rice at about a fifth.' };
    return { plate: p.plate };
  }
  throw new Error('Unknown action.');
}
