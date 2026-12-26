/* art.js - the drawings: coach stickers and the 90-day trail. Pure (no DOM).
   STICKERS                      [{kind, label}] in display order
   sticker(kind, size=46, rot=0) -> html svg ('' for an unknown kind such as an old heart / like / fire)
   trail(client, reviews)        -> html svg of the 90-day hill, or '' after day 90, in lifestyle or free mode, paused or finished
   trailLayout(client, reviews)  -> {day, marker, flag, labels: [{id, text, x, y, w, h, size}]} | null  (used by the tests) */
import { html, raw, esc, today, dayNumber, daysBetween, fmtDate } from './util.js?v=4';
import { planMode } from './plan.js?v=4';

export const STICKERS = [{ kind: 'protein', label: 'Protein' }, { kind: 'clean_plate', label: 'All eaten' }, { kind: 'greens', label: 'Greens' }, { kind: 'proud', label: 'Proud' }, { kind: 'water', label: 'Water' }];
const SVG = {
  protein: '<path d="M33 7c13 0 22 11 21 24-1 14-10 25-24 25C17 56 8 47 9 33 10 18 20 7 33 7z" fill="#fff" stroke="#172554" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"></path><circle cx="32" cy="33" r="14" fill="#F9B64B"></circle><circle cx="27" cy="31" r="1.9" fill="#172554"></circle><circle cx="37" cy="31" r="1.9" fill="#172554"></circle><path d="M27.5 36.5q4.5 4.5 9 0" fill="none" stroke="#172554" stroke-width="2" stroke-linecap="round"></path>',
  clean_plate: '<circle cx="32" cy="33" r="24" fill="#fff" stroke="#172554" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"></circle><circle cx="32" cy="33" r="16" fill="#D8E6FA"></circle><circle cx="27" cy="31" r="1.9" fill="#172554"></circle><circle cx="37" cy="31" r="1.9" fill="#172554"></circle><path d="M27.5 36.5q4.5 4.5 9 0" fill="none" stroke="#172554" stroke-width="2" stroke-linecap="round"></path><path d="M53 8v7M57 11.500h-8" fill="none" stroke="#EA580C" stroke-width="2.4" stroke-linecap="round"></path>',
  greens: '<path d="M26 38h13l-2 17q-4.500 3-9 0z" fill="#BFE0B4" stroke="#172554" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"></path><path d="M16 42c-9-2-10-13-2-16-1-11 13-15 18-8 6-7 19-2 17 8 9 3 7 15-2 16z" fill="#6DB37B" stroke="#172554" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"></path><circle cx="27" cy="31" r="1.9" fill="#172554"></circle><circle cx="37" cy="31" r="1.9" fill="#172554"></circle><path d="M27.5 36.5q4.5 4.5 9 0" fill="none" stroke="#172554" stroke-width="2" stroke-linecap="round"></path>',
  proud: '<path d="M32 4v7M9 14l5 5M55 14l-5 5M3 36h6M61 36h-6" fill="none" stroke="#EA580C" stroke-width="2.6" stroke-linecap="round"></path><circle cx="32" cy="34" r="17" fill="#FFD27A" stroke="#172554" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"></circle><circle cx="27" cy="31" r="1.9" fill="#172554"></circle><circle cx="37" cy="31" r="1.9" fill="#172554"></circle><path d="M27.5 36.5q4.5 4.5 9 0" fill="none" stroke="#172554" stroke-width="2" stroke-linecap="round"></path>',
  water: '<path d="M16 9h32l-4 46q-12 4-24 0z" fill="#fff" stroke="#172554" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"></path><path d="M18 21q7-4 14 0t14 0l-3 32q-11 3.500-22 0z" fill="#A9D3F2"></path><circle cx="27" cy="31" r="1.9" fill="#172554"></circle><circle cx="37" cy="31" r="1.9" fill="#172554"></circle><path d="M27.5 36.5q4.5 4.5 9 0" fill="none" stroke="#172554" stroke-width="2" stroke-linecap="round"></path>',
};
export function sticker(kind, size = 46, rot = 0) {
  if (!SVG[kind]) return '';
  const label = STICKERS.find((s) => s.kind === kind).label;
  return raw(`<svg class="sticker" viewBox="0 0 64 64" width="${Number(size)}" height="${Number(size)}" role="img" aria-label="Sticker: ${esc(label)}" style="transform:rotate(${Number(rot)}deg)">${SVG[kind]}</svg>`);
}

// ---------- The 90-day trail ----------
const W = 350, H = 108, TOP = 14; // TOP: room for "You" above the highest point
const PATH = 'M0 78C50 70 70 52 110 56S170 84 215 70S285 22 350 24';
const SEG = [[[0, 78], [50, 70], [70, 52], [110, 56]], [[110, 56], [150, 60], [170, 84], [215, 70]], [[215, 70], [260, 56], [285, 22], [350, 24]]];
const PTS = []; // [x, y, length so far]
SEG.forEach((p) => {
  for (let i = PTS.length ? 1 : 0; i <= 100; i++) {
    const t = i / 100, u = 1 - t;
    const at = (k) => u * u * u * p[0][k] + 3 * u * u * t * p[1][k] + 3 * u * t * t * p[2][k] + t * t * t * p[3][k];
    const x = at(0), y = at(1), last = PTS[PTS.length - 1];
    PTS.push([x, y, last ? last[2] + Math.hypot(x - last[0], y - last[1]) : 0]);
  }
});
const LEN = PTS[PTS.length - 1][2];
// Day 1 and day 90 sit inside the picture: the marker never leaves it and never covers the flag.
const S0 = PTS.find((p) => p[0] >= 14)[2], S1 = PTS.find((p) => p[0] >= 306)[2];
function point(day) {
  const s = S0 + ((Math.min(90, Math.max(1, day)) - 1) / 89) * (S1 - S0);
  const p = PTS.find((q) => q[2] >= s) || PTS[PTS.length - 1];
  return { x: p[0], y: p[1] + TOP, s };
}
const box = (x, y, w, h) => ({ x, y, w, h });
const hits = (a, b) => a.x < b.x + b.w + 2 && b.x < a.x + a.w + 2 && a.y < b.y + b.h && b.y < a.y + a.h;
const crossesPath = (b) => PTS.some(([x, y]) => x > b.x - 2 && x < b.x + b.w + 2 && y + TOP > b.y - 1 && y + TOP < b.y + b.h + 1);
// First spot near (cx, cy) that is inside the picture and free. Spots off the path win over spots on it.
function place(taken, text, size, w, cx, cy, spots) {
  const h = size + 3;
  const all = [];
  for (const [dx, dy] of spots) {
    const x = Math.min(W - 1 - w, Math.max(1, cx + dx - w / 2)), y = Math.min(H - 1 - h, Math.max(1, cy + dy - h / 2));
    const b = { ...box(x, y, w, h), text, size };
    if (!taken.some((t) => hits(b, t))) all.push(b);
  }
  return all.find((b) => !crossesPath(b)) || all[0] || null;
}
const widthOf = (text, size) => Math.ceil([...text].reduce((n, c) => n + (' .,il1'.includes(c) ? 0.3 : c >= 'A' && c <= 'Z' ? 0.68 : 0.57), 0) * size);
const below = (w) => [[0, 16], [w / 2 - 6, 16], [6 - w / 2, 16], [0, 27], [w / 2, 30], [-w / 2, 30], [0, -16], [w / 2, -16], [-w / 2, -16],
  [w / 2 + 16, 4], [-w / 2 - 16, 4], [0, 42], [0, -30], [w, 30], [-w, 30], [0, 100], [w / 2 + 20, 100], [-w / 2 - 20, 100], [w + 30, 100], [-w - 30, 100]];

export function trailLayout(client, reviews = []) {
  if (!client?.start_date || planMode(client) !== 'program' || client.status === 'paused' || client.status === 'done') return null;
  const day = dayNumber(client);
  if (day > 90) return null;
  const you = point(day);
  const marker = box(you.x - 12, you.y - 12, 24, 24);
  const flag = box(324, TOP + 3, 15, 22);
  const next = reviews.filter((r) => r.status === 'planned' && r.review_date >= today()).sort((a, b) => a.review_date.localeCompare(b.review_date))[0];
  const nextDay = next ? daysBetween(client.start_date, next.review_date) + 1 : null;
  const review = next && nextDay <= 90 ? { ...point(nextDay), day: nextDay, date: next.review_date } : null;
  const day7 = point(7);
  const taken = [marker, flag];
  const labels = [];
  const add = (id, b) => { if (b) { taken.push(b); labels.push({ id, ...b }); } };
  const ww = (t, s) => widthOf(t, s);
  add('you', place(taken, 'You', 12, ww('You', 12), you.x, you.y, [[0, -20], [22, -12], [-22, -12], [0, 21], [26, 0], [-26, 0]]));
  add('day90', place(taken, 'Day 90', 11, ww('Day 90', 11), 330, TOP + 24, [[0, 14], [6, 27], [-24, 27], [8, 42], [-48, -2], [-30, 42], [0, 60], [-70, 0]]));
  if (review) { const t = 'Review ' + fmtDate(review.date); add('review', place(taken, t, 11, ww(t, 11), review.x, review.y, below(ww(t, 11)))); }
  // "Day 7" is dropped when the marker or a review sits on that spot
  if (!review || Math.abs(review.day - 7) > 1) add('day7', place(taken, 'Day 7', 11, ww('Day 7', 11), day7.x, day7.y, below(ww('Day 7', 11)).slice(0, 9)));
  return { day, marker, flag, you, review, day7, labels };
}

export function trail(client, reviews = []) {
  const l = trailLayout(client, reviews);
  if (!l) return '';
  const { you, review, day7, day } = l;
  const n = (v) => +v.toFixed(1);
  const dot = (p, r, fill, stroke = '') => `<circle cx="${n(p.x)}" cy="${n(p.y)}" r="${r}" fill="${fill}"${stroke}/>`;
  const alt = `Day ${day} of 90 on the trail.${review ? ' Next review on ' + fmtDate(review.date) + '.' : ''}`;
  const text = l.labels.map((b) => `<text data-l="${b.id}" x="${n(b.x)}" y="${n(b.y + b.size - 0.5)}" textLength="${b.w}" lengthAdjust="spacingAndGlyphs" font-size="${b.size}" font-weight="${b.id === 'you' ? 600 : 400}" fill="${b.id === 'you' ? '#172554' : '#5B6478'}">${esc(b.text)}</text>`).join('');
  return html`${raw(`<svg class="trail" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(alt)}">
<circle cx="292" cy="${26 + TOP}" r="15" fill="#FDEEE3"/>
<g transform="translate(0 ${TOP})"><path d="${PATH}V${H}H0Z" fill="#F1EFEA"/>
<path d="${PATH}" fill="none" stroke="#172554" stroke-opacity=".35" stroke-width="2" stroke-dasharray="2 6" stroke-linecap="round"/>
<path d="${PATH}" fill="none" stroke="#EA580C" stroke-width="3" stroke-linecap="round" stroke-dasharray="${n(you.s)} ${n(LEN + 10)}"/>
<path d="M338 24V4l-14 5 14 5" fill="#EA580C" stroke="#172554" stroke-width="1.8" stroke-linejoin="round"/></g>
${day >= 7 ? dot(day7, 4, '#EA580C') : dot(day7, 4, '#FAF8F4', ' stroke="#172554" stroke-width="1.5"')}
${review ? dot(review, 5, '#FAF8F4', ' stroke="#172554" stroke-width="1.8"') : ''}
<g data-marker>${dot(you, 12, '#172554')}<path d="M${n(you.x - 5)} ${n(you.y + 0.5)}l3.5 3.5 6.5-7" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g>
${text}</svg>`)}`;
}
