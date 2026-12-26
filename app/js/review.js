/* review.js - the coach review flow: 1 Omron, 2 Tape, 3 Photos, 4 Note. Also the coach's own check (dr.own):
   the same first three steps on their own record, everything optional, no note, no next review, no notification.
   Step 1 takes the 7 screen photos in one go, in any order: each is resized, uploaded and read on its own, then
   put on its number. What cannot be placed waits under "Which one is this?".
   Drafts live in memory per client and are saved to the database after each step, so a closed tab or a failed
   upload loses nothing. Photos are resized on the device before upload. Exports reviewView ownCheckView */
import { icon, html, raw, busy, toast, num, fmtNum, fmtDelta, fmtDate, fmtDateY, today, dayNumber, addDays, firstName, resizeImage, errMsg } from './util.js?v=3';
import * as api from './api.js?v=3';
import { S, actions, inputs, back, lede, navigate, setView, setDirty, confirmSheet } from './shell.js?v=3';
import { OMRON, TAPE, previousValues, autoKind, reviewLabel, firstLast, KIND_LABEL, doneReviews } from './plan.js?v=3';
import { checkNumber, parseNum } from './checks.js?v=3';
import { coachable, weekday } from './coach.js?v=3';
import { todaysSelf, carry, offlineNote } from './log.js?v=3';
import { SC_HELP, bodySvg } from './guide.js?v=3';

const drafts = new Map(); // draft id (client id, or own:<client id>:<reading or today>) -> draft
let dr = null;            // the draft on screen
const BODY = ['front', 'back', 'left', 'right'];
const MODEST = ['modest_front', 'modest_back', 'modest_left', 'modest_right'];
const SLOT_LABEL = { front: 'Front', back: 'Back', left: 'Left', right: 'Right' };
const STEPS = ['Omron', 'Tape', 'Photos', 'Note'];
const ANTI = { f: 'antioxidant', label: 'Antioxidant score (Prysm), optional', unit: '' };
const SPECS = [...OMRON, ANTI, ...TAPE];
const specOf = (f) => SPECS.find((s) => s.f === f);
const nameOf = (f) => specOf(f).label;
const BLURRY = 0.7;
const SAMPLES = ['83.6', '29.4', '14', '28.3'];

const reason = (e) => errMsg(e).replace(/\.+$/, '');
const onScreen = (d) => d === dr && S.route.startsWith(d.own ? '/me/check' : `/client/${d.c.id}/review/`);
// Re-render without taking the keyboard away from whoever is typing.
function paint(d = dr, top = false) {
  if (!onScreen(d)) return;
  const at = document.activeElement;
  const f = at?.dataset?.f; const note = at?.dataset?.on; const caret = f || note ? at.selectionStart : null;
  S.keepScroll = !top;
  setView(render(), { flow: true });
  const again = f ? document.querySelector(`input[data-f="${f}"]`) : note ? document.querySelector(`[data-on="${note}"]`) : null;
  if (again) { again.focus({ preventScroll: true }); try { again.setSelectionRange(caret, caret); } catch (e) { /* date input */ } }
}
const touched = () => setDirty('review:' + dr.id);

export async function reviewView({ id, rid }) {
  const c = coachable(await api.getClient(id));
  const reviews = await api.getReviews(id);
  const have = drafts.get(id);
  // carry on with a draft that holds unsaved work or is part way through, unless its review was cancelled meanwhile
  if (have && (have.rid === rid || have.reviewId === rid) && (S.dirty.has('review:' + id) || have.step || have.inbox.length)
    && (!have.reviewId || reviews.some((r) => r.id === have.reviewId))) {
    dr = have; dr.c = c; dr.reviews = reviews; return { html: render(), opts: { flow: true } };
  }
  const row = rid !== 'new' ? reviews.find((r) => r.id === rid) : null;
  if (rid !== 'new' && !row) throw new Error('This review was not found.');
  const others = reviews.filter((r) => r.id !== row?.id);
  const kind = row && row.kind !== 'review' ? row.kind : autoKind(c, others);
  const vals = {}; SPECS.forEach((s) => { if (row && num(row[s.f]) !== null) vals[s.f] = String(row[s.f]); });
  dr = { id, rid, c, reviews, row, kind, step: 0, vals, conf: {}, notes: {}, reading: {}, typed: new Set(), accepted: new Set(), inbox: [], manual: false,
    photos: {}, existing: {}, existingPath: {}, guides: {}, modest: false, prev: previousValues(reviews, row?.id),
    note: row?.note || '', next: addDays(today(), 14), reviewId: row?.id || null, status: row?.status || 'planned', date: row?.review_date || today() };
  drafts.set(id, dr);
  // photos already on this review, and faint guides from the previous finished one
  const prevR = doneReviews(others).filter((r) => r.kind !== 'self' && (!row || r.review_date <= row.review_date)).pop();
  await loadPhotos(dr, async () => (prevR ? api.getPhotos(id, prevR.id) : []));
  return { html: render(), opts: { flow: true } };
}

async function loadPhotos(d, guidePhotos) {
  try {
    const paths = [];
    d.existing = {}; d.existingPath = {}; d.guides = {};
    if (d.row) { const ph = await api.getPhotos(d.c.id, d.row.id); ph.forEach((p) => { d.existingPath[p.kind] = p.path; }); paths.push(...Object.values(d.existingPath)); }
    (await guidePhotos()).forEach((p) => { d.guides[p.kind] = p.path; }); paths.push(...Object.values(d.guides));
    const urls = await api.signedUrls(paths);
    Object.entries(d.existingPath).forEach(([k, p]) => { d.existing[k] = urls[p] || ''; });
    Object.keys(d.guides).forEach((k) => { d.guides[k] = urls[d.guides[k]] || ''; });
  } catch (e) { toast('Earlier photos could not be loaded: ' + errMsg(e), 'error'); }
}

// A coach's own check. /me/check is today's reading (the same row the weigh screen writes), /me/check/<id> an older one.
export async function ownCheckView({ rid }) {
  const c = S.client;
  const reviews = await api.getReviews(c.id);
  const now = todaysSelf(reviews);
  const row = rid ? reviews.find((r) => r.id === rid && r.status === 'done' && r.created_by === S.me.id) : now;
  if (rid && !row) throw new Error('This reading was not found, or it is not yours to change.');
  const forToday = !rid || rid === now?.id;
  const id = `own:${c.id}:${forToday ? 'today' : rid}`;
  const saved = {}; SPECS.forEach((s) => { if (row && num(row[s.f]) !== null) saved[s.f] = String(row[s.f]); });
  const date = row?.review_date || today();
  const prev = previousValues(reviews.filter((r) => r.review_date <= date), row?.id);
  const have = drafts.get(id);
  if (have && (S.dirty.has('review:' + id) || have.inbox.length) && (!have.reviewId || have.reviewId === row?.id)) {
    // unsaved work is kept; what was not touched follows the saved reading (a weigh-in may have changed it)
    dr = have;
    SPECS.forEach(({ f }) => {
      if ((dr.vals[f] ?? '') === (dr.base[f] ?? '')) { if (saved[f] === undefined) delete dr.vals[f]; else dr.vals[f] = saved[f]; }
      if (saved[f] === undefined) delete dr.base[f]; else dr.base[f] = saved[f];
    });
    Object.assign(dr, { c, reviews, row, prev, date, reviewId: row?.id || null });
  } else {
    dr = { own: true, id, c, reviews, row, step: 0, vals: { ...saved }, base: saved, conf: {}, notes: {}, reading: {}, typed: new Set(), accepted: new Set(), inbox: [], manual: false,
      photos: {}, existing: {}, existingPath: {}, guides: {}, modest: false, prev, note: '', reviewId: row?.id || null, date };
    drafts.set(id, dr);
  }
  if (forToday && carry.weight) { dr.vals.weight = carry.weight; dr.typed.add('weight'); touched(); }
  carry.weight = '';
  const d = dr;
  await loadPhotos(d, async () => {
    const all = await api.getPhotos(c.id);
    const older = doneReviews(reviews).filter((r) => r.id !== row?.id && r.review_date <= date && all.some((p) => p.review_id === r.id && BODY.includes(p.kind))).pop();
    return older ? all.filter((p) => p.review_id === older.id && BODY.includes(p.kind)) : [];
  });
  return { html: render(), opts: { flow: true } };
}

// ---------- rendering ----------
function problem(f) {
  if (dr.own && dr.base[f] !== undefined && dr.vals[f] === dr.base[f]) return null; // already saved, so already confirmed
  const r = checkNumber(f, dr.vals[f], dr.prev[f]);
  return r.ok || (!r.hard && dr.accepted.has(f + ':' + r.value)) ? null : r;
}
function warnBox(f) {
  const r = problem(f);
  if (!r) return '';
  const fix = r.fix !== null ? html`<button type="button" class="b-btn ghost small auto" data-act="rvFix" data-f="${f}" data-v="${r.fix.toFixed(1)}">Use ${r.fix.toFixed(1)}</button>`
    : r.hard ? '' : html`<button type="button" class="b-btn ghost small auto" data-act="rvAccept" data-f="${f}">Yes, it is right</button>`;
  return html`<div class="rv-warn" role="alert"><span class="grow">${r.msg}</span>${fix}</div>`;
}
function metaLine(f) {
  const s = specOf(f); const p = dr.prev[f]; const v = parseNum(dr.vals[f]);
  if (p === undefined) return '';
  const d = s.d ?? 1;
  const diff = v === null || Number.isNaN(v) || problem(f) ? null : v - p; // the warning below says it already
  const up = diff !== null && (s.group ? diff > 3 : s.thr !== undefined && Math.abs(diff) > s.thr);
  return html`Last ${fmtNum(p, d)}${diff === null ? '' : html` <span class="chg ${up ? 'bad' : ''}">${fmtDelta(diff, d)}</span>`}${up ? html` <span class="chg bad">${s.group ? 'Went up, check' : 'Big jump, check'}</span>` : ''}`;
}
function statusLine(f) {
  if (dr.reading[f]) return html`<span class="ai-badge"><span class="spin sm"></span> Reading the photo</span>`;
  if (dr.notes[f]) return html`<span class="ai-badge bad">${dr.notes[f]}</span>`;
  return dr.conf[f] !== undefined && dr.conf[f] < BLURRY ? html`<span class="ai-badge bad">Blurry, please check</span>` : '';
}
const urlOf = (kind) => dr.photos[kind]?.url || dr.existing[kind] || '';
function numRow(spec, camera = false) {
  const f = spec.f; const kind = 'omron_' + f; const url = urlOf(kind); const label = spec.label + (spec.unit ? ', ' + spec.unit : '');
  const blurry = dr.conf[f] !== undefined && dr.conf[f] < BLURRY;
  return html`<div class="rv-row">
    ${camera ? html`<label class="camera ${url ? 'has' : ''}"><input class="vh" type="file" accept="image/*" data-on="rvPhoto" data-kind="${kind}" aria-label="${url ? 'Retake' : 'Add'} the photo of the ${spec.label} screen">${url ? html`<img class="thumb" src="${url}" alt="">` : icon('camera')}</label>` : ''}
    <span class="grow"><span class="b-label block">${label}</span><span class="b-sub block" data-meta="${f}">${metaLine(f)}</span><span class="block">${statusLine(f)}</span></span>
    <input class="numin ${blurry || problem(f) ? 'check' : ''}" inputmode="decimal" autocomplete="off" data-on="rvVal" data-f="${f}" value="${dr.vals[f] ?? ''}" aria-label="${label}">
    <div class="rv-warnbox" data-warn="${f}">${warnBox(f)}</div>
    ${dr.own && SC_HELP[f] ? html`<details class="rv-how"><summary>How to measure<span class="vh">, ${spec.label}</span></summary><div class="rv-how-body">${bodySvg(f)}<ul>${SC_HELP[f].map((t) => html`<li class="b-sub">${t}</li>`)}</ul></div></details>` : ''}</div>`;
}

const WAITING = { wait: 'Waiting', up: 'Saving photo', read: 'Reading' };
function queueBlock() {
  const busyItems = dr.inbox.filter((i) => !i.want && WAITING[i.state]); // a retake shows on its own row
  const failed = dr.inbox.filter((i) => i.state === 'failed');
  const sort = dr.inbox.filter((i) => i.state === 'sort');
  const thumb = (i) => html`<img class="thumb big-thumb" src="${i.url}" alt="Photo ${i.n}">`;
  return html`
    ${busyItems.length ? html`<div class="b-card pad stack-sm" role="status"><p class="b-label"><b>Reading ${busyItems.length} ${busyItems.length === 1 ? 'photo' : 'photos'}</b></p>
      <ul class="rv-queue">${busyItems.map((i) => html`<li>${thumb(i)}<span class="b-sub">${i.state === 'wait' ? '' : html`<span class="spin sm"></span>`}${WAITING[i.state]}</span></li>`)}</ul></div>` : ''}
    ${failed.length ? html`<h2 class="lab">Not saved yet</h2>${failed.length > 1 ? html`<button type="button" class="b-btn" data-act="rvRetryAll">Try all ${failed.length} again</button>` : ''}<div class="b-card">${failed.map((i) => html`<div class="rv-row">${thumb(i)}<span class="grow b-sub">${i.why}</span>
      <div class="rv-pick"><button type="button" class="b-btn small" data-act="rvRetry" data-n="${i.n}">Try again</button><button type="button" class="b-btn ghost small" data-act="rvDrop" data-n="${i.n}">Remove</button></div></div>`)}</div>` : ''}
    ${sort.length ? html`<h2 class="lab">Which one is this?</h2><div class="b-card">${sort.map((i) => html`<div class="rv-row">${thumb(i)}<span class="grow b-sub">${i.why}</span>
      <div class="rv-pick"><select data-on="rvPick" data-n="${i.n}" aria-label="Which screen is photo ${i.n}"><option value="">Choose the screen</option>${OMRON.map((o) => html`<option value="${o.f}">${o.label}</option>`)}</select>
        ${i.retry ? html`<button type="button" class="b-btn ghost small auto" data-act="rvRetry" data-n="${i.n}">Read again</button>` : ''}
        <button type="button" class="b-btn ghost small auto" data-act="rvDrop" data-n="${i.n}">Remove</button></div></div>`)}</div>` : ''}`;
}

const possessive = (c) => (c.sex === 'male' ? 'his' : c.sex === 'female' ? 'her' : 'their');
const picker = (cls, content, label) => html`<label class="${cls}"><input class="vh" type="file" accept="image/*" multiple data-on="rvMany" aria-label="${label}">${content}</label>`;
const hasStep1 = () => dr.manual || dr.inbox.length || OMRON.some((o) => dr.vals[o.f] !== undefined || urlOf('omron_' + o.f));
const what = () => (dr.row ? reviewLabel(dr.c, dr.row, dr.reviews) : KIND_LABEL[dr.kind]).toLowerCase();

const NEXT = ['tape', 'photos'];
function stepEmpty() {
  return fieldsOf[dr.step]().every((f) => !String(dr.vals[f] ?? '').trim() && dr.base[f] === undefined)
    && (dr.step !== 0 || (!dr.inbox.length && !OMRON.some((o) => urlOf('omron_' + o.f))));
}
const nextLabel = () => `${stepEmpty() ? 'Skip' : 'Save'}, next is ${NEXT[dr.step]}`;
const relabel = () => { const b = dr.own && document.querySelector('[data-act="rvNext"]'); if (b) b.textContent = nextLabel(); };
const finishBtn = () => html`<button type="button" class="b-btn ghost quiet" data-act="rvFinish">Save and finish</button>`;
const ownStart = () => html`<h1 class="b-title big-title">Your <em>full check</em>.</h1>
  <p class="b-lede">Everything is optional. Fill all of it, or only some.</p>
  <p class="b-sub">For the 7 Omron numbers, photograph the screens with your face in the picture, then add them together. The app sorts and reads them.</p>
  ${picker('drop', html`<span class="drop-art" aria-hidden="true">${SAMPLES.map((v) => raw(omronArt(v)))}</span><span><span class="drop-t">Add the 7 photos</span><span class="b-sub block">One go, any order</span></span>`, 'Add the 7 photos')}
  <button type="button" class="b-btn ghost" data-act="rvManual">Type the numbers instead</button>
  <div class="err" data-err role="alert" hidden></div>
  <button type="button" class="b-btn ghost" data-act="rvNext">${nextLabel()}</button>
  ${dr.reviewId ? finishBtn() : ''}
  <p class="b-sub center">Next: tape, then 4 body photos. It saves after every step.</p>`;

function stepOmron() {
  if (!hasStep1()) {
    if (dr.own) return ownStart();
    return html`<h1 class="b-title big-title">${firstName(dr.c.full_name)}'s <em>${what()}</em>.</h1>
      <p class="b-lede">Photograph all 7 Omron screens with ${possessive(dr.c)} face in the picture, then add them together. The app sorts and reads them.</p>
      ${picker('drop', html`<span class="drop-art" aria-hidden="true">${SAMPLES.map((v) => raw(omronArt(v)))}</span><span><span class="drop-t">Add the 7 photos</span><span class="b-sub block">One go, any order</span></span>`, 'Add the 7 photos')}
      <button type="button" class="b-btn ghost" data-act="rvManual">Type the numbers instead</button>
      <p class="b-sub center">Next: tape, 4 body photos, your note. It saves after every step.</p>`;
  }
  const read = OMRON.filter((o) => urlOf('omron_' + o.f)).length;
  return html`${dr.own ? html`<h1 class="b-title big-title">Your <em>Omron</em> numbers.</h1><p class="b-lede">All optional. Fill what you have.</p>` : html`<h1 class="b-title big-title">Check the <em>7 numbers</em>.</h1>`}
    ${queueBlock()}
    <div class="b-card">${OMRON.map((o) => numRow(o, true))}${numRow(ANTI)}</div>
    ${dr.own ? ownNav() : html`<div class="err" data-err role="alert" hidden></div>
    <button type="button" class="b-btn" data-act="rvNext">Looks right, next is tape</button>`}
    ${picker('quiet-pick', read ? 'Add the photos again' : 'Add the 7 photos', read ? 'Add the photos again' : 'Add the 7 photos')}
    <p class="b-sub center">Tap a small picture to retake just that one.</p>`;
}
function omronArt(v) {
  return `<svg viewBox="0 0 52 52" width="52" height="52"><rect width="52" height="52" fill="#D9D3C7"/><circle cx="14" cy="17" r="8" fill="#C99A78"/><path d="M3 42q11-19 22 0v10H3z" fill="#5E7FA8"/><rect x="22" y="21" width="27" height="20" rx="4" fill="#2A3140"/><rect x="25" y="24" width="21" height="11" rx="2" fill="#C5D6C4"/><text x="35.5" y="33" text-anchor="middle" font-size="8.5" font-weight="600" fill="#172554" font-family="Geist, sans-serif">${Number(v)}</text></svg>`;
}
function stepTape() {
  return html`<h1 class="b-title big-title">Tape <em>measure</em>.</h1>
    ${dr.own ? html`<p class="b-lede">All optional. Measure what you can.</p>` : ''}
    ${['Waist', 'Leg', 'Arm'].map((g) => html`<h2 class="lab">${g}, cm</h2><div class="b-card">${TAPE.filter((t) => t.group === g).map((t) => numRow(t))}</div>`)}
    ${nav()}`;
}
function slot(kind, label) {
  const mine = urlOf(kind); const guide = dr.guides[kind];
  return html`<label class="slot ${mine ? 'has' : ''}"><input class="vh" type="file" accept="image/*" data-on="rvPhoto" data-kind="${kind}" data-body="1" aria-label="${label} photo">
    ${mine ? html`<img src="${mine}" alt="${label} photo">` : guide ? html`<img class="guide" src="${guide}" alt="Previous ${label} photo">` : ''}
    <span class="slot-label">${icon('camera')} ${label}${!mine && guide ? ' (last time)' : ''}</span></label>`;
}
function ownPhotos() {
  return html`<h1 class="b-title big-title">Four <em>photos</em>.</h1>
    <p class="b-lede">All optional. Only you can see these photos, even when you share your numbers with your team leader.</p>
    <div class="slots">${BODY.map((k) => html`<div class="slot-cell">${slot(k, SLOT_LABEL[k])}${urlOf(k) ? html`<button type="button" class="text-btn" data-act="rvRemove" data-kind="${k}" aria-label="Remove the ${k} photo">Remove</button>` : ''}</div>`)}</div>
    <ul class="b-card tick-list">${['Hold the phone at body height, level.', 'Keep your face in focus.', 'Stand in front of a plain wall.', 'Wear contrasting clothes that show your body shape.'].map((t) => html`<li class="b-row"><span class="dot"></span><span>${t}</span></li>`)}</ul>
    ${ownNav()}`;
}
function stepPhotos() {
  if (dr.own) return ownPhotos();
  return html`<h1 class="b-title big-title">Four <em>photos</em>.</h1>
    <div class="slots">${BODY.map((k) => slot(k, SLOT_LABEL[k]))}</div>
    <button type="button" class="b-chip btn modest ${dr.modest ? 'on' : ''}" data-act="rvModest" aria-pressed="${dr.modest}">Modest set (for Nu Skin challenge)</button>
    ${dr.modest ? html`<p class="b-sub">Modest set: the same four angles in modest clothing.</p><div class="slots">${MODEST.map((k) => slot(k, SLOT_LABEL[k.replace('modest_', '')] + ' (modest)'))}</div>` : ''}
    <ul class="b-card tick-list">${['Hold the phone at body height, level.', 'Keep the face in focus.', 'Stand in front of a plain wall.', 'Wear contrasting clothes that show the body shape.'].map((t) => html`<li class="b-row"><span class="dot"></span><span>${t}</span></li>`)}</ul>
    ${nav()}`;
}
const worse = (r) => (r.s.f === 'muscle' ? r.d < 0 : r.s.f === 'bmr' ? false : r.d > 0);
function stepNote() {
  const rows = [...OMRON, ...TAPE].map((s) => { const p = dr.prev[s.f]; const v = parseNum(dr.vals[s.f]); return v !== null && !Number.isNaN(v) && p !== undefined && v !== p ? { s, d: v - p, now: v } : null; }).filter(Boolean);
  const name = firstName(dr.c.full_name);
  const w = firstLast(dr.reviews, 'weight'); const now = parseNum(dr.vals.weight);
  const change = w.n && now ? Number((now - w.first).toFixed(1)) : 0;
  const planned = dr.reviews.find((r) => r.status === 'planned' && r.id !== dr.reviewId);
  return html`<h1 class="b-title big-title">Your <em>note</em>.</h1>
    ${lede(`Day ${dayNumber(dr.c)}${change ? `, ${Math.abs(change).toFixed(1)} kg ${change < 0 ? 'down' : 'up'} since the start` : ''}.`, '')}
    <h2 class="lab">Changes since last time</h2><div class="b-card">${rows.length ? rows.map((r) => html`<div class="b-row"><span class="grow b-label">${r.s.label}</span><span class="b-num b-label">${fmtNum(r.now, 1)}</span><span class="chg b-num delta ${worse(r) ? 'bad' : ''}">${fmtDelta(r.d, 1)}</span></div>`) : html`<div class="b-row"><span class="b-sub">No earlier numbers to compare with.</span></div>`}</div>
    <label class="field"><span>Coach note: what you agreed</span><textarea rows="5" data-on="rvNote" placeholder="What went well, and what to focus on next">${dr.note}</textarea></label>
    ${planned ? html`<p class="b-sub">The next review is already planned for ${weekday(planned.review_date)} ${fmtDate(planned.review_date)}.</p>`
    : html`<label class="field"><span>Next review date</span><input type="date" value="${dr.next}" data-on="rvDate"></label>`}
    <div class="err" data-err role="alert" hidden></div>
    ${dr.c.user_id ? '' : html`<p class="b-sub">${name} has not joined yet. They will see it after joining.</p>`}
    <button type="button" class="b-btn" data-act="rvSend">${dr.c.user_id ? 'Send to ' + name : 'Save review'}</button>
    <button type="button" class="b-btn ghost" data-act="rvPrev">Back</button>`;
}
const ownNav = () => html`<div class="err" data-err role="alert" hidden></div>
  ${dr.step < 2 ? html`<button type="button" class="b-btn" data-act="rvNext">${nextLabel()}</button>${finishBtn()}` : html`<button type="button" class="b-btn" data-act="rvFinish">Save</button>`}
  ${dr.step ? html`<button type="button" class="b-btn ghost" data-act="rvPrev">Back</button>` : ''}`;
const nav = () => dr.own ? ownNav() : html`<div class="err" data-err role="alert" hidden></div><button type="button" class="b-btn" data-act="rvNext">Save and continue</button><button type="button" class="b-btn ghost" data-act="rvPrev">Back</button>`;
function render() {
  const c = dr.c;
  const steps = dr.own ? STEPS.slice(0, 3) : STEPS;
  return html`${dr.own ? back('#/me/numbers', 'My numbers') : back('#/client/' + c.id, c.full_name)}
    <nav class="rv-steps" aria-label="Steps">${steps.map((s, i) => html`<button type="button" class="${i <= dr.step ? 'on' : ''}" data-act="rvStep" data-s="${i}" aria-label="Step ${i + 1} of ${steps.length}, ${s}" ${i === dr.step ? raw('aria-current="step"') : ''}><i></i></button>`)}</nav>
    ${dr.own && dr.date !== today() ? html`<p class="b-sub">Reading of ${fmtDateY(dr.date)}</p>` : ''}
    ${[stepOmron, stepTape, stepPhotos, stepNote][dr.step]()}`;
}

// ---------- photos of the Omron screens ----------
let count = 0; let running = 0;
const jobs = [];
function pump() {
  while (running < 2 && jobs.length) {
    const job = jobs.shift(); running++;
    job().finally(() => { running--; pump(); });
  }
}
const drop = (d, item) => { d.inbox = d.inbox.filter((i) => i !== item); };
function place(d, item, f, value, conf) {
  const kind = 'omron_' + f;
  d.photos[kind] = { blob: item.blob, url: item.url, path: item.path, saved: false };
  if (!d.typed.has(f) && value !== null) { d.vals[f] = String(value); d.conf[f] = conf; }
  delete d.notes[f];
  drop(d, item);
}
// Upload, then read. want: the screen the coach already chose for this photo (null: the reader says which it is).
async function handle(d, item) {
  const want = item.want;
  try {
    if (!item.path) { item.state = 'up'; paint(d); item.path = await api.uploadBlob(d.c.id, item.blob); }
  } catch (e) {
    console.warn(e); item.state = 'failed'; item.why = reason(e).replace(/\. Your photo is still here, try again$/, '') + '. The photo is still here.';
    if (want) delete d.reading[want];
    paint(d); return;
  }
  item.state = 'read';
  if (want) d.reading[want] = true;
  if (want && d.photos['omron_' + want]?.blob === item.blob) d.photos['omron_' + want].path = item.path;
  paint(d);
  let res;
  try {
    const answer = await api.ai({ action: 'omron', client_id: d.c.id, review_id: d.reviewId || undefined, path: item.path, ...(want ? { field: want } : {}) });
    res = answer.results?.[0] || answer;
    if (res.error) throw new Error(res.error);
  } catch (e) {
    console.warn(e);
    if (want) { delete d.reading[want]; d.notes[want] = `Couldn't read it: ${reason(e)}. Please type the number.`; drop(d, item); }
    else { item.state = 'sort'; item.retry = true; item.why = `Could not read this one: ${reason(e)}.`; }
    paint(d); return;
  }
  const value = res.value === null || res.value === undefined ? null : Number(res.value);
  const field = OMRON.some((o) => o.f === res.field) ? res.field : null;
  const conf = typeof res.confidence === 'number' ? res.confidence : 1;
  if (want) {
    delete d.reading[want]; drop(d, item);
    if (value === null) d.notes[want] = "Couldn't read this photo. Please type the number.";
    else if (field && field !== want) d.notes[want] = `This looks like the ${nameOf(field)} screen. Please check the number.`;
    else if (!d.typed.has(want)) { d.vals[want] = String(value); d.conf[want] = conf; delete d.notes[want]; }
  } else if (value === null || !field) {
    item.state = 'sort'; item.retry = false; item.why = 'Could not read this one.';
  } else if (d.photos['omron_' + field]) {
    item.state = 'sort'; item.retry = false; item.field = field; item.value = value; item.conf = conf;
    item.why = `A second photo of the ${nameOf(field)} screen, it shows ${value}.`;
  } else place(d, item, field, value, conf);
  paint(d);
}
const newItem = (d, blob, want = null) => ({ n: ++count, blob, url: URL.createObjectURL(blob), path: '', state: 'wait', want });
const queue = (d, item) => { item.state = 'wait'; jobs.push(() => handle(d, item)); pump(); };

inputs.rvMany = async (el) => {
  const d = dr; const files = [...(el.files || [])]; el.value = '';
  if (!files.length) return;
  // adding a whole set again replaces what the photos filled in, never what was typed
  if (files.length >= OMRON.length) {
    OMRON.forEach((o) => { delete d.photos['omron_' + o.f]; delete d.existing['omron_' + o.f]; delete d.existingPath['omron_' + o.f]; delete d.notes[o.f]; delete d.conf[o.f]; });
    d.inbox = [];
  }
  touched();
  const added = [];
  for (const file of files) {
    try {
      // sizes chosen to stay on the free storage plan: Omron screens 960 px
      const item = newItem(d, await resizeImage(file, { max: 960, quality: 0.7 }));
      added.push(item); d.inbox.push(item); paint(d);
    } catch (e) { toast(errMsg(e), 'error'); }
  }
  added.forEach((item) => queue(d, item));
  paint(d);
};
inputs.rvPick = async (el) => {
  const d = dr; const item = d.inbox.find((i) => i.n === Number(el.dataset.n)); const f = el.value;
  if (!item || !f) return;
  const kind = 'omron_' + f; const old = d.photos[kind];
  if (old) d.inbox.push({ n: ++count, blob: old.blob, url: old.url, path: old.path, state: 'sort', want: null, why: `Was on ${nameOf(f)} before your pick.` });
  delete d.conf[f];
  if (item.field === f && item.value !== undefined) { place(d, item, f, item.value, item.conf); paint(d); return; }
  d.photos[kind] = { blob: item.blob, url: item.url, path: item.path, saved: false };
  item.want = f; d.reading[f] = true;
  queue(d, item);
  paint(d);
};
actions.rvRetry = (el) => {
  const item = dr.inbox.find((i) => i.n === Number(el.dataset.n));
  if (item) { queue(dr, item); paint(); }
};
actions.rvRetryAll = () => { dr.inbox.filter((i) => i.state === 'failed').forEach((i) => queue(dr, i)); paint(); };
actions.rvDrop = (el) => {
  const item = dr.inbox.find((i) => i.n === Number(el.dataset.n));
  if (item) { URL.revokeObjectURL(item.url); drop(dr, item); paint(); }
};

// one photo at a time: a retake of one screen, or a body photo
inputs.rvPhoto = async (el) => {
  const file = el.files?.[0]; if (!file) return;
  const d = dr; const kind = el.dataset.kind; const body = !!el.dataset.body;
  try {
    // body photos 1080 px, 4:5
    const blob = await resizeImage(file, body ? { max: 1080, quality: 0.7, ratio45: true } : { max: 960, quality: 0.7 });
    touched();
    const url = URL.createObjectURL(blob);
    d.photos[kind] = { blob, url, path: '', saved: false };
    if (!body) {
      const f = kind.slice(6);
      d.typed.delete(f); delete d.notes[f]; delete d.conf[f]; // the old number stays until the new one is read
      d.reading[f] = true;
      const item = newItem(d, blob, f); item.url = url;
      d.inbox = d.inbox.filter((i) => i.want !== f);
      d.inbox.push(item); queue(d, item);
    }
    paint(d);
  } catch (e) { toast(errMsg(e), 'error'); }
};

// ---------- typing and moving ----------
const refresh = (f) => {
  const meta = document.querySelector(`[data-meta="${f}"]`); if (meta) meta.innerHTML = String(metaLine(f));
  const warn = document.querySelector(`[data-warn="${f}"]`); if (warn) warn.innerHTML = String(warnBox(f));
  document.querySelector(`input[data-f="${f}"]`)?.classList.toggle('check', !!problem(f));
};
inputs.rvVal = (el) => {
  const f = el.dataset.f; dr.vals[f] = el.value; dr.typed.add(f);
  delete dr.conf[f]; delete dr.notes[f]; // typed by hand, so the reading badges go
  touched(); refresh(f); relabel();
  const badge = el.closest('.rv-row').querySelector('.ai-badge'); if (badge && !dr.reading[f]) badge.remove();
  showErr('');
};
inputs.rvNote = (el) => { dr.note = el.value; touched(); };
inputs.rvDate = (el) => { dr.next = el.value; touched(); };
actions.rvFix = (el) => { const f = el.dataset.f; dr.vals[f] = el.dataset.v; dr.typed.add(f); delete dr.conf[f]; const input = document.querySelector(`input[data-f="${f}"]`); if (input) input.value = el.dataset.v; touched(); refresh(f); relabel(); showErr(''); };
actions.rvAccept = (el) => { const f = el.dataset.f; dr.accepted.add(f + ':' + parseNum(dr.vals[f])); refresh(f); showErr(''); };
actions.rvManual = () => { dr.manual = true; paint(dr, true); document.querySelector('input[data-f="weight"]')?.focus({ preventScroll: true }); };
actions.rvStep = (el) => { dr.step = Number(el.dataset.s); paint(dr, true); };
actions.rvModest = () => { dr.modest = !dr.modest; paint(); };
actions.rvPrev = () => { dr.step = Math.max(0, dr.step - 1); paint(dr, true); };
function showErr(m) { const e = document.querySelector('[data-err]'); if (e) { e.textContent = m; e.hidden = !m; } else if (m) toast(m, 'error'); }

// Stops on the first number that cannot be saved yet, on whichever step it is.
function numbersOk(fields) {
  const bad = fields.find((f) => problem(f));
  if (!bad) return true;
  const step = specOf(bad).group ? 1 : 0;
  if (dr.step !== step) { dr.step = step; paint(dr, true); }
  showErr(`Please check ${nameOf(bad)} first. ${problem(bad).hard ? 'This number cannot be saved.' : 'Change it, or tap "Yes, it is right".'}`);
  const input = document.querySelector(`input[data-f="${bad}"]`);
  input?.scrollIntoView({ block: 'center' }); input?.focus({ preventScroll: true });
  return false;
}
async function readyToSave() {
  const reading = dr.inbox.some((i) => WAITING[i.state]) || Object.keys(dr.reading).length;
  if (reading) { showErr('The photos are still being read. Give it a moment.'); return false; }
  if (!dr.inbox.length) return true;
  const n = dr.inbox.length;
  const go = await confirmSheet({ title: `${n} ${n === 1 ? 'photo is' : 'photos are'} not sorted`, text: `A photo that is not on one of the 7 numbers is not saved with this ${dr.own ? 'check' : 'review'}.`, yes: 'Continue without them', no: 'Go back' });
  if (go) { dr.inbox.forEach((i) => URL.revokeObjectURL(i.url)); dr.inbox = []; paint(); }
  return go;
}

// ---------- saving ----------
async function persist(final) {
  const c = dr.c; const payload = { client_id: c.id, kind: dr.kind, note: dr.note.trim() || null };
  SPECS.forEach((s) => {
    const r = checkNumber(s.f, dr.vals[s.f]);
    if (!r.hard) payload[s.f] = r.value; // a number that cannot be saved stays in the draft until it is fixed
  });
  const finishing = final && dr.status !== 'done';
  if (final) {
    if (payload.bmi === null && payload.weight !== null && c.height_cm) {
      const bmi = Math.round((payload.weight / ((c.height_cm / 100) ** 2)) * 10) / 10;
      if (!checkNumber('bmi', bmi).hard) payload.bmi = bmi;
    }
    payload.status = 'done';
    payload.review_date = dr.row?.status === 'done' ? dr.row.review_date : today();
  } else { payload.status = dr.status; payload.review_date = dr.date; }
  if (!dr.reviewId) payload.created_by = S.me.id;
  const r = await api.saveReview(dr.reviewId, payload);
  dr.reviewId = r.id; dr.status = r.status; dr.date = r.review_date;
  // upload any new photos; a failed upload throws and the photo stays in the draft for a retry
  for (const [kind, p] of Object.entries(dr.photos)) {
    if (p.saved) continue;
    if (!p.path) p.path = await api.uploadBlob(c.id, p.blob);
    await api.insertPhoto({ client_id: c.id, review_id: r.id, kind, path: p.path, created_by: S.me.id });
    p.saved = true;
  }
  return { finishing };
}
const fieldsOf = [() => [...OMRON.map((o) => o.f), 'antioxidant'], () => TAPE.map((t) => t.f), () => [], () => SPECS.map((s) => s.f)];
const hasWeight = () => parseNum(dr.vals.weight) !== null;
function needWeight() {
  if (dr.step !== 0) { dr.step = 0; paint(dr, true); }
  if (!document.querySelector('input[data-f="weight"]')) { dr.manual = true; paint(dr, true); }
  showErr('Add the weight first. The other numbers can wait.');
  const input = document.querySelector('input[data-f="weight"]');
  input?.scrollIntoView({ block: 'center' }); input?.focus({ preventScroll: true });
}
function missing() {
  const photos = BODY.filter((k) => !urlOf(k)).length;
  return [
    TAPE.every((t) => parseNum(dr.vals[t.f]) === null) ? 'tape' : '',
    photos ? `${photos} body photo${photos > 1 ? 's' : ''}` : '',
    dr.note.trim() ? '' : 'your note',
  ].filter(Boolean);
}
// ---------- the coach's own check ----------
// undefined: a number that cannot be saved yet; null: empty
const valid = (d, f) => { const r = checkNumber(f, d.vals[f]); return r.hard ? undefined : r.value; };
const changedFields = (d) => SPECS.filter(({ f }) => (d.vals[f] ?? '') !== (d.base[f] ?? ''));
const newPhotos = (d) => Object.entries(d.photos).filter(([, p]) => !p.saved);
const anything = (d) => SPECS.some((s) => (valid(d, s.f) ?? null) !== null) || Object.keys(d.photos).length > 0 || Object.keys(d.existingPath).length > 0;
// Only what changed is written, so a weight logged elsewhere today is never overwritten by an empty field.
async function persistOwn(d) {
  const patch = {}; const sent = {};
  changedFields(d).forEach(({ f }) => { const v = valid(d, f); if (v !== undefined) { patch[f] = v; sent[f] = d.vals[f]; } });
  const photos = newPhotos(d);
  if (!Object.keys(patch).length && !photos.length) return;
  // files first, so a failed upload never leaves an empty reading behind
  for (const [, p] of photos) if (!p.path) p.path = await api.uploadBlob(d.c.id, p.blob);
  if (!d.reviewId) {
    const r = await api.saveReview(null, { client_id: d.c.id, kind: 'self', status: 'done', review_date: today(), created_by: S.me.id, ...patch });
    d.reviewId = r.id; d.date = r.review_date;
  } else if (Object.keys(patch).length) await api.saveReview(d.reviewId, patch);
  Object.assign(d.base, sent);
  for (const [kind, p] of photos) {
    await api.insertPhoto({ client_id: d.c.id, review_id: d.reviewId, kind, path: p.path, created_by: S.me.id });
    p.saved = true; d.existingPath[kind] = p.path;
    try { const { warning } = await api.removeReviewPhotos(d.reviewId, kind, p.path); if (warning) console.warn(warning); } catch (e) { console.warn('Old photo not removed:', e); }
  }
}
async function ownSave(el, finish) {
  const d = dr;
  if (!numbersOk(fieldsOf[finish ? 3 : d.step]())) return;
  if ((finish || d.step === 0) && !await readyToSave()) return;
  const some = anything(d);
  if (!some && finish) return showErr('Add at least one number or photo first.');
  if (some && (changedFields(d).length || newPhotos(d).length) && offlineNote()) return showErr('You are offline. Everything you entered is still here. Connect and tap again.');
  await busy(el, async () => {
    showErr('');
    if (some) { await persistOwn(d); setDirty('review:' + d.id, changedFields(d).length > 0); } // a number that could not be saved yet stays unsaved work
    if (!finish) { d.step = Math.min(2, d.step + 1); paint(d, true); return; }
    Object.values(d.photos).forEach((p) => URL.revokeObjectURL(p.url));
    drafts.delete(d.id); dr = null;
    toast('Check saved');
    navigate('#/me/numbers');
  }, (m) => showErr('Not saved: ' + m.replace(/\. Your photo is still here, try again\.?$/, '').replace(/\.+$/, '') + '. Everything you entered is still here.'));
}
actions.rvFinish = (el) => ownSave(el, true);
actions.rvRemove = async (el) => {
  const d = dr; const kind = el.dataset.kind;
  const saved = !!d.reviewId && !!(d.existingPath[kind] || d.photos[kind]?.saved);
  if (!await confirmSheet({ title: `Remove the ${SLOT_LABEL[kind].toLowerCase()} photo?`, text: saved ? 'It is deleted from this reading for good.' : 'It is not saved yet.', yes: 'Remove', no: 'Keep it', danger: true })) return;
  if (saved) {
    if (offlineNote()) return showErr('You are offline. The photo was not removed.');
    try { const { warning } = await api.removeReviewPhotos(d.reviewId, kind); if (warning) toast(warning, 'error'); }
    catch (e) { console.error(e); return showErr('The photo was not removed: ' + reason(e) + '.'); }
  }
  if (d.photos[kind]) URL.revokeObjectURL(d.photos[kind].url);
  delete d.photos[kind]; delete d.existing[kind]; delete d.existingPath[kind];
  paint(d);
};

actions.rvNext = async (el) => {
  showErr('');
  if (dr.own) return ownSave(el, false);
  if (!numbersOk(fieldsOf[dr.step]())) return;
  if (dr.step === 0 && !await readyToSave()) return;
  if (dr.step === 0 && !hasWeight()) return needWeight();
  const d = dr;
  await busy(document.querySelector('[data-act="rvNext"]') || el, async () => {
    await persist(false);
    setDirty('review:' + d.c.id, false);
    d.step = Math.min(3, d.step + 1); paint(d, true);
  }, (m) => showErr('Could not save this step: ' + m.replace(/\.+$/, '') + '. Everything you entered is still here.'));
};
actions.rvSend = async (el) => {
  const planned = dr.reviews.some((r) => r.status === 'planned' && r.id !== dr.reviewId);
  if (!planned && !dr.next) return showErr('Choose a date for the next review.');
  if (!numbersOk(fieldsOf[3]())) return;
  if (!await readyToSave()) return;
  if (!hasWeight()) return needWeight();
  const gaps = missing();
  if (gaps.length && !await confirmSheet({ title: dr.c.user_id ? 'Send it like this?' : 'Save it like this?', text: `Not filled in yet: ${gaps.join(', ')}`, yes: 'Send anyway', no: 'Go back' })) return;
  const d = dr;
  await busy(document.querySelector('[data-act="rvSend"]') || el, async () => {
    showErr('');
    const { finishing } = await persist(true);
    const fresh = await api.getReviews(d.c.id);
    if (finishing && !fresh.some((r) => r.status === 'planned' && r.id !== d.reviewId)) {
      await api.saveReview(null, { client_id: d.c.id, kind: autoKind(d.c, fresh), status: 'planned', review_date: d.next, created_by: S.me.id });
    }
    if (finishing && d.c.user_id) api.notifyBg({ type: 'review_done', client_id: d.c.id, target_id: d.reviewId });
    const name = firstName(d.c.full_name);
    Object.values(d.photos).forEach((p) => URL.revokeObjectURL(p.url));
    drafts.delete(d.c.id); dr = null;
    setDirty('review:' + d.c.id, false);
    toast(d.c.user_id ? `Review sent to ${name}` : `Review saved. ${name} will see it after joining.`);
    navigate('#/client/' + d.c.id);
  }, (m) => showErr('Could not send the review: ' + m.replace(/\.+$/, '') + '. Everything you entered is still here.'));
};
