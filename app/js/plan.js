/* plan.js - pure logic, no DOM: checklist rules from the ST coaching book, review kind, "needs you"
   computation, the 13-week sheet rows and the SVG line chart.
   planMode(client) -> 'program' | 'lifestyle' | 'free'
   isLifestyle(client, date?)  buildChecklist(client, date?) -> [{name, items:[{key,name,dose}], notes}]  checklistCount(client, date?)
   LIFE [[planKey, name, dose]]  lifeOn(client, planKey)  lifePlan(client) -> the six booleans  hasShake(client)
     The lifestyle checklist (Breakfast, Lunch, Dinner) has only the products switched on; its item keys are the 90-day ones.
   rawReorder shownReorder KIND_LABEL doneReviews coachDone autoKind reviewLabel previousValues(reviews, beforeId)
   OMRON TAPE FIELDS KG reading buildSheet METRICS series firstLast lineChart
   reading(review, field) also takes the derived KG fields (fat_kg, muscle_kg): weight x percent, 1 decimal.
   computeNeeds(data, me) -> {review, meals:[{client, post}], quiet:[{client, text, tag, gap, invite}], answer, stalled, reorder, close, lifeReorder}
     data: {clients, reviews, posts, comments, reactions, helpers?, ticks?} (never pass is_self records) */
import { addDays, addMonths, today, daysBetween, parseYmd, dateOfIso, num, fmtDate, dayNumber, dayNumberOn, html, raw, esc } from './util.js?v=6';

// ---------- Checklist ----------
export const planMode = (client) => ((client.plan || {}).mode === 'free' ? 'free' : client.status === 'lifestyle' || (client.plan || {}).mode === 'lifestyle' ? 'lifestyle' : 'program');
export const isLifestyle = (client, date = today()) => client.status === 'lifestyle' || dayNumberOn(client, date) > 90;

// ---------- Lifestyle products, each switched on or off per person ----------
export const LIFE = [
  ['life_lifepak', 'LifePak', '1 sachet with breakfast, 1 with dinner'],
  ['life_reset', 'RESET', '2 softgels at lunch'],
  ['life_yspan', 'Y-Span', '2 capsules with breakfast, 2 with dinner'],
  ['life_r2', 'R2', '6 R2 Day with breakfast, 2 R2 Night in the evening'],
  ['life_omega', 'Marine Omega', 'As your coach advised'],
  ['life_shake', 'TrimShake', '1 sachet, for dinner'],
];
// records saved before the switches existed keep the products they showed then
export function lifeOn(client, key) {
  const p = client.plan || {}; const own = !!client.is_self;
  if (typeof p[key] === 'boolean') return p[key];
  return { life_lifepak: true, life_omega: !own || !!p.omega, life_yspan: own && !!p.duo, life_r2: own && !!p.duo, life_reset: own && !!p.reset, life_shake: false }[key];
}
// for the move to lifestyle: all six written out, and the extras used on the 90 days come along
export function lifePlan(client) {
  const p = client.plan || {}; const had = { life_r2: p.duo, life_yspan: p.duo, life_reset: p.reset };
  return Object.fromEntries(LIFE.map(([k]) => [k, (typeof p[k] !== 'boolean' && !!had[k]) || lifeOn(client, k)]));
}

export function buildChecklist(client, date = today()) {
  const plan = client.plan || {}; const day = dayNumberOn(client, date);
  const g = (name) => ({ name, items: [], notes: [] });
  if (planMode(client) === 'free') return [];
  if (isLifestyle(client, date)) {
    const bf = g('Breakfast'), noon = g('Lunch'), din = g('Dinner');
    const add = (on, gr, slot, name, dose) => { if (lifeOn(client, on)) gr.items.push({ key: `${slot}:${name}`, name, dose }); };
    add('life_lifepak', bf, 'breakfast', 'LifePak', '1 sachet');
    add('life_r2', bf, 'breakfast', 'R2 Day', '6 capsules');
    add('life_yspan', bf, 'breakfast', 'Y-Span', '2 capsules');
    add('life_omega', bf, 'breakfast', 'Marine Omega', 'as your coach advised');
    add('life_reset', noon, 'noon', 'RESET', '2 softgels');
    add('life_shake', din, 'afternoon', 'TrimShake', '1 sachet + 250 ml cold water');
    add('life_lifepak', din, 'afternoon', 'LifePak', '1 sachet');
    add('life_yspan', din, 'afternoon', 'Y-Span', '2 capsules');
    add('life_r2', din, 'afternoon', 'R2 Night', '2 capsules');
    noon.notes.push({ name: 'Lunch', dose: 'plate 50 : 30 : 20 protein : vegetables : carbs' });
    return [bf, noon, din].filter((x) => x.items.length || x.notes.length);
  }
  const early = day <= 7;
  const lp = early ? '1 green + 1 orange' : '1 sachet';
  const morning = g('Morning'), bf = g('Breakfast'), noon = g('Noon'), aft = g('Afternoon');
  if (day <= 15) morning.items.push({ key: 'morning:Jumpstart', name: 'Jumpstart', dose: '1 sachet + 150 ml water' });
  morning.items.push({ key: 'morning:CS Control', name: 'CS Control', dose: '1 capsule' });
  morning.items.push({ key: 'morning:MC Complex', name: 'MC Complex', dose: '2 capsules' });
  bf.items.push({ key: 'breakfast:MyEDGE', name: 'MyEDGE', dose: '1 sachet + 150 ml water' });
  bf.items.push({ key: 'breakfast:LifePak', name: 'LifePak', dose: lp });
  if (plan.duo) {
    bf.items.push({ key: 'breakfast:R2 Day', name: 'R2 Day', dose: early ? '3 capsules' : '6 capsules' });
    bf.items.push({ key: 'breakfast:Y-Span', name: 'Y-Span', dose: early ? '1 capsule' : '2 capsules' });
  }
  if (plan.omega) bf.items.push({ key: 'breakfast:Marine Omega', name: 'Marine Omega', dose: 'as your coach advised' });
  if (plan.reset) noon.items.push({ key: 'noon:RESET', name: 'RESET', dose: '2 softgels' });
  aft.items.push({ key: 'afternoon:TrimShake', name: 'TrimShake', dose: '1 sachet + 250 ml cold water' });
  aft.items.push({ key: 'afternoon:LifePak', name: 'LifePak', dose: lp });
  if (plan.duo) {
    aft.items.push({ key: 'afternoon:Y-Span', name: 'Y-Span', dose: early ? '1 capsule' : '2 capsules' });
    aft.items.push({ key: 'afternoon:R2 Night', name: 'R2 Night', dose: early ? '1 capsule' : '2 capsules' });
  }
  bf.notes.push({ name: 'Breakfast', dose: 'a real meal, protein first. Photograph it in Meals.' });
  noon.notes.push({ name: 'Lunch', dose: 'plate 50 : 30 : 20 protein : vegetables : carbs' });
  aft.notes.push({ name: 'Fruit snacks', dose: 'fruit when you are hungry between meals' });
  return [morning, bf, noon, aft].filter((x) => x.items.length || x.notes.length);
}
// R2 Night is the one item taken at night; where its dose does not say so, the screens do.
export const doseText = (i) => (i.name === 'R2 Night' && !/bed|night|evening/i.test(i.dose) ? `${i.dose}, in the evening` : i.dose);
// Lifestyle reorder date: plan.next_reorder, or start + 90 days. Shown rolled forward monthly so it is never in the past.
export const rawReorder = (client) => (client.plan || {}).next_reorder || addDays(client.start_date, 90);
export function shownReorder(client) {
  let d = rawReorder(client); let n = 0;
  while (d < today() && n < 60) { d = addMonths(d, 1); n++; }
  return d;
}
export const checklistCount = (client, date) => buildChecklist(client, date).reduce((n, gr) => n + gr.items.length, 0);
export const hasShake = (client) => buildChecklist(client).some((gr) => gr.items.some((i) => i.key === 'afternoon:TrimShake'));

// ---------- Review helpers ----------
export const KIND_LABEL = { kickstart: 'Kickstart', day7: 'Day 7 review', review: 'Review', close: 'Day 90 close', checkin: 'Lifestyle check-in', self: 'Self-check' };
export const doneReviews = (rs) => rs.filter((r) => r.status === 'done');
export const coachDone = (rs) => doneReviews(rs).filter((r) => r.kind !== 'self');

export function autoKind(client, reviews) {
  const done = coachDone(reviews); const day = dayNumber(client);
  if (!done.length) return 'kickstart';
  if (day > 90 || client.status === 'lifestyle') return 'checkin';
  if (done.length === 1 && day >= 5 && day <= 10) return 'day7';
  return 'review';
}
// A label for a row in the timeline: the nth coach review is "Review n"; after day 90 it is a check-in.
export function reviewLabel(client, r, reviews) {
  const d = daysBetween(client.start_date, r.review_date) + 1;
  if (r.kind === 'self') return 'Self-check';
  if (r.kind === 'close') return 'Day 90 close';
  if (d > 90 || r.kind === 'checkin') return 'Lifestyle check-in';
  if (r.kind === 'kickstart') return 'Kickstart';
  if (r.kind === 'day7') return 'Day 7 review';
  const n = reviews.filter((x) => x.kind === 'review' && (x.review_date < r.review_date || (x.review_date === r.review_date && x.created_at <= r.created_at))).length;
  return `Review ${n}`;
}
export function previousValues(reviews, beforeId) {
  // latest non-null value per field among done reviews other than the one being edited
  const out = {};
  doneReviews(reviews).filter((r) => r.id !== beforeId).sort((a, b) => (a.review_date + a.created_at).localeCompare(b.review_date + b.created_at))
    .forEach((r) => FIELDS.forEach((f) => { if (num(r[f]) !== null) out[f] = num(r[f]); }));
  return out;
}

export const OMRON = [
  { f: 'weight', label: 'Weight', unit: 'kg', thr: 5, d: 1 },
  { f: 'body_fat', label: 'Body fat', unit: '%', thr: 5, d: 1 },
  { f: 'visceral', label: 'Visceral fat', unit: '', thr: 4, d: 0 },
  { f: 'bmi', label: 'BMI', unit: '', thr: 2.5, d: 1 },
  { f: 'bmr', label: 'BMR', unit: 'kcal', thr: 300, d: 0 },
  { f: 'body_age', label: 'Body age', unit: '', thr: 8, d: 0 },
  { f: 'muscle', label: 'Skeletal muscle', unit: '%', thr: 4, d: 1 },
];
export const TAPE = [
  { f: 'waist_p5', label: 'Waist, 5 cm above navel', group: 'Waist', short: 'Above navel (+5)', unit: 'cm' },
  { f: 'navel', label: 'Navel level', group: 'Waist', short: 'Navel (0)', unit: 'cm' },
  { f: 'hips_m5', label: '5 cm below navel', group: 'Waist', short: 'Below navel (−5)', unit: 'cm' },
  { f: 'hips_m10', label: '10 cm below navel', group: 'Waist', short: 'Below navel (−10)', unit: 'cm' },
  { f: 'thigh', label: 'Thigh, 15 cm above knee', group: 'Leg', short: 'Thigh (+15)', unit: 'cm' },
  { f: 'calf', label: 'Calf, 10 cm below knee', group: 'Leg', short: 'Calf (−10)', unit: 'cm' },
  { f: 'arm', label: 'Arm, 12 cm above elbow', group: 'Arm', short: 'Arm (+12)', unit: 'cm' },
];
export const FIELDS = [...OMRON.map((o) => o.f), 'antioxidant', ...TAPE.map((t) => t.f)];

// Derived from the weight and percent of the SAME reading; not database columns, so not in FIELDS.
export const KG = { fat_kg: 'body_fat', muscle_kg: 'muscle' };
export function reading(r, f) {
  if (!KG[f]) return num(r[f]);
  const w = num(r.weight), pct = num(r[KG[f]]);
  return w === null || pct === null ? null : Math.round((w * pct) / 10) / 10;
}

// ---------- Monitoring sheet ----------
export function buildSheet(client, reviews) {
  const weeks = Array.from({ length: 13 }, () => null);
  doneReviews(reviews).sort((a, b) => (a.review_date + a.created_at).localeCompare(b.review_date + b.created_at)).forEach((r) => {
    const w = Math.floor(daysBetween(client.start_date, r.review_date) / 7);
    if (w >= 0 && w <= 12) weeks[w] = r; // later entries in the same week replace earlier ones
  });
  const val = (r, f) => (r ? num(r[f]) : null);
  const kg = (r, f) => (r ? reading(r, f) : null);
  const rows = [
    { label: 'Date', get: (r) => r?.review_date || null, date: true },
    { label: 'Weight (kg)', get: (r) => val(r, 'weight'), d: 1, key: 'weight' },
    { label: 'BMI', get: (r) => val(r, 'bmi'), d: 1 },
    { label: 'Body age', get: (r) => val(r, 'body_age'), d: 0 },
    { label: 'Antioxidant (Prysm)', get: (r) => val(r, 'antioxidant'), d: 0 },
    { label: 'Muscle %', get: (r) => val(r, 'muscle'), d: 1 },
    { label: 'Muscle kg', get: (r) => kg(r, 'muscle_kg'), d: 1, auto: true },
    { label: 'Body fat %', get: (r) => val(r, 'body_fat'), d: 1 },
    { label: 'Body fat kg', get: (r) => kg(r, 'fat_kg'), d: 1, auto: true },
    { label: 'Visceral fat', get: (r) => val(r, 'visceral'), d: 0 },
    { label: 'BMR (kcal)', get: (r) => val(r, 'bmr'), d: 0 },
    { label: 'Navel (0)', get: (r) => val(r, 'navel'), d: 1 },
    { label: 'Above navel (+5)', get: (r) => val(r, 'waist_p5'), d: 1 },
    { label: 'Below navel (−5)', get: (r) => val(r, 'hips_m5'), d: 1 },
    { label: 'Below navel (−10)', get: (r) => val(r, 'hips_m10'), d: 1 },
    { label: 'Arm (+12)', get: (r) => val(r, 'arm'), d: 1 },
    { label: 'Thigh (+15)', get: (r) => val(r, 'thigh'), d: 1 },
    { label: 'Calf (−10)', get: (r) => val(r, 'calf'), d: 1 },
  ];
  rows.forEach((row) => {
    row.cells = weeks.map((r) => row.get(r));
    if (!row.date) {
      const have = row.cells.filter((v) => v !== null);
      row.change = have.length > 1 ? have[have.length - 1] - have[0] : null;
    }
  });
  return rows;
}

// ---------- Progress numbers ----------
export const METRICS = {
  weight: { label: 'Weight', f: 'weight', unit: 'kg', d: 1 },
  body_fat: { label: 'Body fat', f: 'body_fat', unit: '%', d: 1 },
  muscle: { label: 'Muscle', f: 'muscle', unit: '%', d: 1 },
  navel: { label: 'Waist', f: 'navel', unit: 'cm', d: 1 },
};
export function series(reviews, f) {
  return doneReviews(reviews).filter((r) => reading(r, f) !== null)
    .sort((a, b) => (a.review_date + a.created_at).localeCompare(b.review_date + b.created_at))
    .map((r) => ({ date: r.review_date, v: reading(r, f), self: r.kind === 'self' }));
}
export function firstLast(reviews, f) {
  const s = series(reviews, f);
  return { first: s[0]?.v ?? null, last: s[s.length - 1]?.v ?? null, n: s.length };
}

// ---------- SVG line chart (coach reviews = filled dots, self entries = hollow) ----------
export function lineChart(points, unit, d = 1) {
  if (!points.length) return html`<div class="chart-empty">No numbers yet. They appear after the first review.</div>`;
  const W = 340, H = 190, L = 38, R = 14, T = 16, B = 28;
  const vs = points.map((p) => p.v); let lo = Math.min(...vs), hi = Math.max(...vs);
  if (hi - lo < 1) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.15; lo -= pad; hi += pad;
  const t0 = parseYmd(points[0].date).getTime(), t1 = parseYmd(points[points.length - 1].date).getTime();
  const X = (p) => (t1 === t0 ? (L + W - R) / 2 : L + ((parseYmd(p.date).getTime() - t0) / (t1 - t0)) * (W - L - R));
  const Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const grid = [0, 0.5, 1].map((k) => { const v = lo + (hi - lo) * k; return `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="rgba(23,37,84,.1)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" class="ax">${v.toFixed(d)}</text>`; }).join('');
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${X(p).toFixed(1)} ${Y(p.v).toFixed(1)}`).join(' ');
  const dots = points.map((p) => `<circle cx="${X(p).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="5" fill="${p.self ? '#fff' : '#172554'}" stroke="#172554" stroke-width="2"/>`).join('');
  const d0 = points[0].date, d1 = points[points.length - 1].date;
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const lab = (s) => `${parseYmd(s).getDate()} ${mon[parseYmd(s).getMonth()]}`;
  const xl = points.length > 1 ? `<text x="${L}" y="${H - 8}" class="ax">${lab(d0)}</text><text x="${W - R}" y="${H - 8}" text-anchor="end" class="ax">${lab(d1)}</text>` : `<text x="${(L + W - R) / 2}" y="${H - 8}" text-anchor="middle" class="ax">${lab(d0)}</text>`;
  return raw(`<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(unit)} over time">${grid}<path d="${path}" fill="none" stroke="#172554" stroke-width="2" stroke-linejoin="round"/>${dots}${xl}</svg>`);
}

// ---------- "Needs you" ----------
// data: {clients, reviews (all), posts (last 14 days), comments, reactions}
export function computeNeeds({ clients: all, reviews, posts, comments, reactions, helpers = [], ticks = [] }, me) {
  const clients = all.filter((c) => !c.is_self);
  const t = today(); const out = { review: [], meals: [], quiet: [], stalled: [], reorder: [], close: [], answer: [], lifeReorder: [] };
  const byClient = (arr) => { const m = new Map(); arr.forEach((x) => { if (!m.has(x.client_id)) m.set(x.client_id, []); m.get(x.client_id).push(x); }); return m; };
  const rv = byClient(reviews), ps = byClient(posts);
  const cmByPost = new Map(), rxByPost = new Map();
  const userOf = new Map(clients.map((c) => [c.id, c.user_id]));
  comments.forEach((c) => { if (c.post_id && c.author_id !== userOf.get(c.client_id)) cmByPost.set(c.post_id, true); });
  reactions.forEach((r) => { if (r.post_id && r.author_id !== userOf.get(r.client_id)) rxByPost.set(r.post_id, true); });
  clients.filter((c) => c.status === 'active').forEach((c) => {
    const rs = rv.get(c.id) || []; const day = dayNumber(c);
    // review due
    const planned = rs.filter((r) => r.status === 'planned').sort((a, b) => a.review_date.localeCompare(b.review_date))[0];
    if (planned && planned.review_date <= addDays(t, 2)) {
      const late = planned.review_date < t;
      out.review.push({ client: c, text: `${KIND_LABEL[planned.kind] || 'Review'} ${late ? 'was due ' + fmtDate(planned.review_date) : planned.review_date === t ? 'today' : 'on ' + fmtDate(planned.review_date)}`, date: planned.review_date, tag: planned.review_date === t ? 'Today' : late ? 'Overdue' : 'Soon', hot: planned.review_date <= t, reviewId: planned.id });
    } else if (!planned) {
      const done = coachDone(rs);
      const lastDone = done.map((r) => r.review_date).sort().pop();
      if (!done.length) {
        if (c.start_date <= t) out.review.push({ client: c, text: 'Kickstart not done yet', tag: 'Kickstart', hot: true });
      } else if (done.length === 1 && done[0].kind !== 'day7' && day >= 7 && day <= 21) {
        out.review.push({ client: c, text: 'Day 7 review not done yet', tag: 'Day 7', hot: true });
      } else if (day <= 90 && daysBetween(lastDone, t) >= 21) {
        out.review.push({ client: c, text: `No review planned, last one ${fmtDate(lastDone)}`, tag: 'Plan', hot: false });
      }
    }
    // stalled
    const ws = doneReviews(rs).filter((r) => num(r.weight) !== null).sort((a, b) => a.review_date.localeCompare(b.review_date)).slice(-3);
    if (ws.length === 3 && daysBetween(ws[0].review_date, ws[2].review_date) >= 10 && num(ws[2].weight) >= num(ws[0].weight)) {
      out.stalled.push({ client: c, text: `Weight not down over ${daysBetween(ws[0].review_date, ws[2].review_date)} days`, tag: 'Stalled' });
    }
    // reorder
    if ((day >= 25 && day <= 30) || (day >= 55 && day <= 60) || (day >= 85 && day <= 90)) {
      out.reorder.push({ client: c, text: `Day ${day}, time to reorder`, tag: 'Reorder' });
    }
    // day 90 done, still active
    if (day > 90) out.close.push({ client: c, text: `Day 90 done, still on the 90-day plan`, tag: 'Lifestyle' });
  });
  // gone quiet: never joined, or nothing logged for 2 days or more (posts are loaded for the last 14 days)
  const lastTick = new Map();
  ticks.forEach((x) => { if (x.done !== false && (!lastTick.has(x.client_id) || x.day > lastTick.get(x.client_id))) lastTick.set(x.client_id, x.day); });
  clients.filter((c) => c.status === 'active' || c.status === 'lifestyle').forEach((c) => {
    if (c.start_date > t) return;
    const age = daysBetween(c.start_date, t);
    if (!c.user_id && (c.plan || {}).paper) return; // on paper only: nothing to log in the app, so never quiet
    if (!c.user_id) { out.quiet.push({ client: c, text: 'Has not opened the invite yet', tag: 'Invite', gap: age, invite: true }); return; }
    if (age < 2) return;
    const days = (ps.get(c.id) || []).map((p) => dateOfIso(p.created_at)).concat(lastTick.get(c.id) || []).sort();
    const last = days[days.length - 1];
    const gap = last ? daysBetween(last, t) : age;
    if (gap < 2) return;
    const text = last ? `Nothing logged for ${gap} days` : age > 14 ? 'Nothing logged in the last 14 days' : `Nothing logged yet, day ${age + 1}`;
    out.quiet.push({ client: c, text, tag: 'Nudge', gap, invite: false });
  });
  out.quiet.sort((a, b) => b.gap - a.gap);
  // lifestyle clients: reorder due within 3 days of the reorder date (or already past it)
  clients.filter((c) => c.status === 'lifestyle').forEach((c) => {
    const due = rawReorder(c);
    if (due <= addDays(t, 3)) out.lifeReorder.push({ client: c, text: due < t ? `Reorder was due ${fmtDate(due)}` : due === t ? 'Reorder due today' : `Reorder due ${fmtDate(due)}`, tag: due <= t ? 'Due' : 'Soon', hot: due <= t });
  });
  // posts to answer (last 14 days, which is all that is loaded; no coach comment or reaction)
  const since = addDays(t, -14);
  const byC = new Map();
  posts.filter((p) => p.kind === 'meal' || p.kind === 'weighin' || p.kind === 'note').forEach((p) => {
    if (dateOfIso(p.created_at) < since) return;
    if (cmByPost.get(p.id) || rxByPost.get(p.id)) return;
    const c = clients.find((x) => x.id === p.client_id); if (!c || c.status === 'done') return;
    if (!byC.has(c.id)) byC.set(c.id, { client: c, posts: [] });
    byC.get(c.id).posts.push(p);
  });
  const waiting = [];
  byC.forEach((v) => v.posts.filter((p) => p.kind === 'meal').sort((a, b) => b.created_at.localeCompare(a.created_at))
    .forEach((post, rank) => waiting.push({ client: v.client, post, rank })));
  out.meals = waiting.sort((a, b) => a.rank - b.rank || b.post.created_at.localeCompare(a.post.created_at)).map(({ client, post }) => ({ client, post }));
  byC.forEach((v) => out.answer.push({ client: v.client, posts: v.posts, text: `${v.posts.length} post${v.posts.length > 1 ? 's' : ''} waiting for a reply`, tag: 'Reply' }));
  const ids = new Set(); Object.values(out).forEach((l) => l.forEach((x) => ids.add(x.client.id)));
  return { ...out, total: ids.size };
}
