/* bookdata.js - pure logic for the paper TRME Monitoring Book: no DOM, no network, so it can be tested in node.
   The book's sheet has Day 0 and weeks 1 to 12, and these rows in this order. The app keeps the same numbers as
   reviews (one per week), so a book page and the app always show the same thing.
   BOOK_ROWS [{f, label, d, auto?}]    EDIT_FIELDS (the rows a coach types; kg rows are worked out)
   bookRef(client) -> 'Book 3, page 12' | ''   bookSearch(client) -> extra words for the client search
   isPaper(client)  a client who is run on paper only, with no login of their own
   weekOf(start, date) -> week number (0 = Day 0 week)   dateOfWeek(start, n) -> 'YYYY-MM-DD'
   parseBookDate(text, near) -> 'YYYY-MM-DD' | null    near: a date the written one should be close to
   fromRead(read, client) -> {weeks: {n: {date, vals, low: [fields]}}, info}   what the AI read, as a draft
   savedWeeks(client, reviews) -> {n: review}   the review the sheet shows for each week
   planSave({client, reviews, weeks, start, me, today}) -> {ops: [{week, op, id?, row}], errors: [{week, msg}]} */
import { addDays, daysBetween, num, fmtDateY } from './util.js?v=6';
import { checkNumber, parseNum } from './checks.js?v=6';

export const BOOK_ROWS = [
  { f: 'weight', label: 'Weight (kg)', d: 1 },
  { f: 'bmi', label: 'BMI', d: 1 },
  { f: 'body_age', label: 'Body age', d: 0 },
  { f: 'antioxidant', label: 'Antioxidant score', d: 0 },
  { f: 'muscle', label: 'Muscle (%)', d: 1 },
  { f: 'muscle_kg', label: 'Muscle (kg)', d: 1, auto: true },
  { f: 'body_fat', label: 'Body fat (%)', d: 1 },
  { f: 'fat_kg', label: 'Body fat (kg)', d: 1, auto: true },
  { f: 'visceral', label: 'Visceral fat', d: 0 },
  { f: 'bmr', label: 'BMR (kcal)', d: 0 },
  { f: 'navel', label: 'Navel (0)', d: 1 },
  { f: 'waist_p5', label: 'Above navel (+5)', d: 1 },
  { f: 'hips_m5', label: 'Below navel (−5)', d: 1 },
  { f: 'hips_m10', label: 'Below navel (−10)', d: 1 },
  { f: 'arm', label: 'Arm (+12)', d: 1 },
  { f: 'thigh', label: 'Thigh (+15)', d: 1 },
  { f: 'calf', label: 'Calf (−10)', d: 1 },
];
export const EDIT_FIELDS = BOOK_ROWS.filter((r) => !r.auto).map((r) => r.f);
export const WEEKS = 13; // Day 0 plus weeks 1 to 12
export const weekName = (n) => (n === 0 ? 'Day 0' : 'Week ' + n);

// ---------- the client's paper record ----------
const clean = (v) => String(v ?? '').trim();
export function bookRef(c) {
  const p = c?.plan || {}; const no = clean(p.book_no); const page = clean(p.book_page);
  if (!no && !page) return '';
  return [no && 'Book ' + no, page && (no ? 'page ' : 'Page ') + page].filter(Boolean).join(', ');
}
export function bookSearch(c) {
  const p = c?.plan || {}; const no = clean(p.book_no); const page = clean(p.book_page);
  return [no && `book ${no} b${no}`, page && `page ${page} p${page}`, no && page && `b${no}p${page} ${no}/${page}`].filter(Boolean).join(' ').toLowerCase();
}
export const isPaper = (c) => !!c && !c.user_id && !!(c.plan || {}).paper;

// ---------- weeks and dates ----------
export const weekOf = (start, date) => Math.floor(daysBetween(start, date) / 7);
export const dateOfWeek = (start, n) => addDays(start, n * 7);

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, agu: 8, agt: 8, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, des: 12, dec: 12 };
const pad = (n) => String(n).padStart(2, '0');
const valid = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d; };
// Dates in the book are written day first, as Indonesians write them: 3/12, 03-12-26, 3 Des 2026.
export function parseBookDate(text, near) {
  const s = clean(text).toLowerCase();
  if (!s) return null;
  let d, m, y = null;
  let x = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (x) { y = +x[1]; m = +x[2]; d = +x[3]; } else if ((x = /^(\d{1,2})\s*[/.\-]\s*(\d{1,2})(?:\s*[/.\-]\s*(\d{2,4}))?$/.exec(s))) {
    d = +x[1]; m = +x[2]; y = x[3] ? +x[3] : null;
  } else if ((x = /^(\d{1,2})\s*([a-z]{3})[a-z]*\.?(?:\s*(\d{2,4}))?$/.exec(s)) && MONTHS[x[2]]) {
    d = +x[1]; m = MONTHS[x[2]]; y = x[3] ? +x[3] : null;
  } else return null;
  if (y !== null && y < 100) y += 2000;
  const ref = near || new Date().toISOString().slice(0, 10);
  if (y === null) {
    // no year written: the year that puts the date closest to `near`
    const ry = +ref.slice(0, 4);
    const options = [ry - 1, ry, ry + 1].filter((yy) => valid(yy, m, d)).map((yy) => `${yy}-${pad(m)}-${pad(d)}`);
    if (!options.length) return null;
    return options.sort((a, b) => Math.abs(daysBetween(a, ref)) - Math.abs(daysBetween(b, ref)))[0];
  }
  return valid(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : null;
}

// ---------- what the AI read off a photo ----------
const r1 = (v) => Math.round(v * 10) / 10;
export function fromRead(read, client) {
  const weeks = {};
  const start = client.start_date;
  let near = start;
  (read?.weeks || []).forEach((w) => {
    const n = Number(w.week);
    if (!Number.isInteger(n) || n < 0 || n >= WEEKS) return;
    const vals = {}; const low = [];
    EDIT_FIELDS.forEach((f) => { const v = num(w[f]); if (v !== null) vals[f] = String(v); });
    // the book has kg rows too; when only the kg was written, the percent follows from the weight
    const wt = num(w.weight);
    [['muscle', 'muscle_kg'], ['body_fat', 'fat_kg']].forEach(([pct, kg]) => {
      const k = num(w[kg]);
      if (vals[pct] === undefined && k !== null && wt) vals[pct] = String(r1((k / wt) * 100));
    });
    (Array.isArray(w.unsure) ? w.unsure : []).forEach((f) => { if (EDIT_FIELDS.includes(f) && vals[f] !== undefined) low.push(f); });
    const date = parseBookDate(w.date, n === 0 ? near : dateOfWeek(near, n));
    if (n === 0 && date) near = date;
    if (!Object.keys(vals).length && !date) return;
    weeks[n] = { date: date || '', dateText: clean(w.date), vals, low, unsure: (Number(w.confidence) || 0) < 0.7 };
  });
  const info = {};
  ['name', 'phone', 'note'].forEach((k) => { if (clean(read?.[k])) info[k] = clean(read[k]); });
  const h = num(read?.height_cm); if (h !== null && h >= 100 && h <= 230) info.height_cm = h;
  const a = num(read?.age); if (a !== null && a >= 10 && a <= 100) info.age = Math.round(a);
  return { weeks, info };
}

// ---------- saving ----------
const sorted = (rs) => [...rs].sort((a, b) => (a.review_date + a.created_at).localeCompare(b.review_date + b.created_at));
// The same rule as the 13-week sheet: the latest done review in a week is that week's.
export function savedWeeks(client, reviews, start = client.start_date) {
  const out = {};
  sorted(reviews.filter((r) => r.status === 'done')).forEach((r) => {
    const w = weekOf(start, r.review_date);
    if (w >= 0 && w < WEEKS) out[w] = r;
  });
  return out;
}

// weeks: {n: {date, vals}} where vals holds what is typed; '' clears a saved number.
export function planSave({ client, reviews, weeks, start = client.start_date, me, today }) {
  const ops = []; const errors = [];
  const saved = savedWeeks(client, reviews, start);
  const planned = sorted(reviews.filter((r) => r.status === 'planned'));
  const kinds = new Set(reviews.filter((r) => r.status === 'done').map((r) => r.kind));
  Object.keys(weeks).map(Number).sort((a, b) => a - b).forEach((n) => {
    const w = weeks[n]; const have = saved[n];
    const date = w.date || have?.review_date || dateOfWeek(start, n);
    if (date > today) return errors.push({ week: n, msg: `${weekName(n)} is dated ${fmtDateY(date)}, which is after today.` });
    const at = weekOf(start, date);
    if (at !== n) return errors.push({ week: n, msg: `${weekName(n)}: the date ${fmtDateY(date)} falls in ${at < 0 ? 'the time before Day 0' : at >= WEEKS ? 'the time after week 12' : weekName(at).toLowerCase()} of this client. Check the date or the start date.` });
    const row = {}; let bad = '';
    EDIT_FIELDS.forEach((f) => {
      if (w.vals[f] === undefined) return;
      const typed = clean(w.vals[f]);
      const before = have ? num(have[f]) : null;
      if (!typed) { if (before !== null) row[f] = null; return; }
      const chk = checkNumber(f, typed, null);
      if (chk.hard) { bad ||= chk.msg; return; }
      const v = parseNum(typed);
      if (v !== before) row[f] = v;
    });
    if (bad) return errors.push({ week: n, msg: `${weekName(n)}: ${bad}` });
    if (have) {
      if (date !== have.review_date) row.review_date = date;
      if (Object.keys(row).length) ops.push({ week: n, op: 'update', id: have.id, row });
      return;
    }
    const numbers = Object.keys(row).filter((k) => row[k] !== null);
    if (!numbers.length) return;
    Object.keys(row).forEach((k) => { if (row[k] === null) delete row[k]; });
    // a planned review in the same week is the one this fills in
    const plan = planned.find((r) => weekOf(start, r.review_date) === n && !ops.some((o) => o.id === r.id));
    if (plan) return ops.push({ week: n, op: 'update', id: plan.id, row: { ...row, status: 'done', review_date: date } });
    const kind = n === 0 && !kinds.has('kickstart') ? 'kickstart' : n === 1 && !kinds.has('day7') ? 'day7' : 'review';
    kinds.add(kind);
    ops.push({ week: n, op: 'insert', row: { ...row, client_id: client.id, kind, status: 'done', review_date: date, created_by: me } });
  });
  return { ops, errors };
}
