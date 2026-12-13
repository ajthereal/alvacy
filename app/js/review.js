/* review.js - the coach review flow: 1 Omron, 2 Tape, 3 Photos, 4 Note.
   The draft lives in memory (module variable `dr`) and is also saved to the database after each step,
   so a closed tab or a failed upload loses nothing. Photos are resized on the device before upload. */
import { icon, html, raw, busy, toast, num, fmtNum, fmtDelta, fmtDate, today, dayNumber, addDays, daysBetween, firstName, resizeImage, errMsg, esc } from './util.js';
import * as api from './api.js';
import { S, actions, inputs, forms, back, chip, lede, navigate, setView } from './shell.js';
import { OMRON, TAPE, FIELDS, previousValues, autoKind, reviewLabel, firstLast, KIND_LABEL, doneReviews } from './plan.js';

let dr = null;
const BODY = ['front', 'back', 'left', 'right'];
const MODEST = ['modest_front', 'modest_back', 'modest_left', 'modest_right'];
const SLOT_LABEL = { front: 'Front', back: 'Back', left: 'Left', right: 'Right' };
const STEPS = ['Omron', 'Tape', 'Photos', 'Note'];
const paint = () => { S.keepScroll = true; setView(render(), { flow: true }); };

export async function reviewView({ id, rid }) {
  const c = await api.getClient(id);
  if (!c) throw new Error('This client was not found.');
  const key = `${id}/${rid}`;
  if (dr && dr.key === key) { dr.c = c; return { html: render(), opts: { flow: true } }; }
  const reviews = await api.getReviews(id);
  const row = rid !== 'new' ? reviews.find((r) => r.id === rid) : null;
  if (rid !== 'new' && !row) throw new Error('This review was not found.');
  const others = reviews.filter((r) => r.id !== row?.id);
  const kind = row && row.kind !== 'review' ? row.kind : autoKind(c, others);
  const vals = {}; FIELDS.forEach((f) => { if (row && num(row[f]) !== null) vals[f] = String(row[f]); });
  dr = { key, c, reviews, row, kind, step: 0, vals, ai: {}, existingPath: {}, prev: previousValues(reviews, row?.id), photos: {}, existing: {}, guides: {}, modest: false,
    note: row?.note || '', next: addDays(today(), 14), reviewId: row?.id || null, status: row?.status || 'planned', date: row?.review_date || today() };
  // photos already attached to this review + faint guides from the previous done review
  try {
    const paths = [];
    if (row) { const ph = await api.getPhotos(id, row.id); ph.forEach((p) => { dr.existing[p.kind] = p.path; dr.existingPath[p.kind] = p.path; }); paths.push(...Object.values(dr.existing)); }
    const prevR = doneReviews(others).filter((r) => r.kind !== 'self' && (!row || r.review_date <= row.review_date)).pop();
    if (prevR) { const ph = await api.getPhotos(id, prevR.id); ph.forEach((p) => { dr.guides[p.kind] = p.path; }); paths.push(...Object.values(dr.guides)); }
    const urls = await api.signedUrls(paths);
    Object.keys(dr.existing).forEach((k) => { dr.existing[k] = urls[dr.existing[k]] || ''; });
    Object.keys(dr.guides).forEach((k) => { dr.guides[k] = urls[dr.guides[k]] || ''; });
  } catch (e) { toast('Earlier photos could not be loaded: ' + errMsg(e), 'error'); }
  return { html: render(), opts: { flow: true } };
}

// ---------- rendering ----------
function flagFor(f, thr, cur, isTape) {
  const p = dr.prev[f]; const v = num(cur);
  if (v === null || p === undefined) return { d: null, flag: false };
  const d = v - p;
  return { d, flag: isTape ? d > 3 : Math.abs(d) > thr };
}
function meta(f, spec, d, isTape) {
  const p = dr.prev[f]; const { d: dd, flag } = flagFor(f, spec.thr, dr.vals[f], isTape);
  const last = p !== undefined ? `Last ${fmtNum(p, d)}` : 'No earlier value';
  if (dd === null) return html`<span class="b-sub">${last}</span>`;
  return html`<span class="b-sub">${last}</span> <span class="chg ${flag ? 'bad' : ''}">${fmtDelta(dd, d)}</span>${flag ? html` <span class="b-chip orange sm">${isTape ? 'Went up, check' : 'Big jump, check'}</span>` : ''}`;
}
function render() {
  const c = dr.c; const day = dayNumber(c);
  const w = firstLast(dr.reviews, 'weight'); const done = doneReviews(dr.reviews);
  const lbl = dr.row ? reviewLabel(c, dr.row, dr.reviews) : KIND_LABEL[dr.kind];
  const down = w.n && num(dr.vals.weight) !== null ? w.first - num(dr.vals.weight) : w.n > 1 ? w.first - w.last : null;
  const steps = html`<div class="chips scroll-x" role="tablist" aria-label="Steps">${STEPS.map((s, i) => html`<button class="b-chip btn ${dr.step === i ? 'on' : ''}" data-act="rvStep" data-s="${i}" role="tab" aria-selected="${dr.step === i}">${i + 1} ${s}</button>`)}</div>`;
  const body = [stepOmron, stepTape, stepPhotos, stepNote][dr.step]();
  return html`${back('#/client/' + c.id, c.full_name)}
    <h1 class="b-title">${lbl} with <em>${firstName(c.full_name)}</em></h1>
    ${lede(`Day ${day}${down !== null && down !== 0 ? `, ${Math.abs(down).toFixed(1)} kg ${down > 0 ? 'down' : 'up'} since the start` : ''}.`, ['Photograph the Omron screens and check each number.', 'Measure the tape points.', 'Take the four photos.', 'Write the note and send.'][dr.step])}
    ${steps}${body}`;
}
const photoThumb = (kind) => (dr.photos[kind] ? html`<img class="thumb" src="${dr.photos[kind].url}" alt="Photo taken">` : dr.existing[kind] ? html`<img class="thumb" src="${dr.existing[kind]}" alt="Saved photo">` : '');
function aiLine(f) {
  const a = dr.ai[f]; if (!a) return '';
  if (a.state === 'reading') return html`<span class="ai-badge"><span class="spin sm"></span> Reading the photo...</span>`;
  if (a.state === 'done') return html`<span class="ai-badge ok">Read by AI, please check</span>`;
  if (a.state === 'error') return html`<span class="ai-badge bad">${a.msg}</span>`;
  return '';
}
function numRow(spec, d, isTape, extra = '') {
  return html`<div class="b-row num-row top">${extra}<span class="grow"><span class="b-label">${spec.label}${spec.unit ? ', ' + spec.unit : ''}</span><span class="block meta" data-meta="${spec.f}">${meta(spec.f, spec, d, isTape)}</span><span class="block" data-ai="${spec.f}">${aiLine(spec.f)}</span></span><input class="numin" inputmode="decimal" data-on="rvVal" data-f="${spec.f}" data-tape="${isTape ? 1 : ''}" value="${dr.vals[spec.f] ?? ''}" aria-label="${spec.label}"></div>`;
}
const omronCount = () => OMRON.filter((o) => dr.photos['omron_' + o.f] || dr.existingPath['omron_' + o.f]).length;
function stepOmron() {
  return html`<div class="b-card">${OMRON.map((o) => numRow(o, o.d, false, html`<label class="camera ${dr.photos['omron_' + o.f] || dr.existing['omron_' + o.f] ? 'has' : ''}" aria-label="Photo of ${o.label} screen"><input class="vh" type="file" accept="image/*" data-on="rvPhoto" data-kind="omron_${o.f}">${photoThumb('omron_' + o.f) || icon('camera')}</label>`))}
    ${numRow({ f: 'antioxidant', label: 'Antioxidant score (Prysm), optional', unit: '' }, 0, false)}</div>
    ${omronCount() >= 2 ? html`<button class="b-btn ghost" data-act="rvAiAll">Read all photos with AI</button>` : ''}
    <p class="b-sub">After you add a photo the AI reads the number for you. Always check it before you continue. You can type over it.</p>
    <p class="b-sub">Photo tip: include the client's face and the Omron screen in the same photo.</p>
    ${nav(true, 'Save and continue')}`;
}
function stepTape() {
  const groups = ['Waist', 'Leg', 'Arm'];
  return html`${groups.map((g) => html`<section class="stack-sm"><p class="b-sub grp-label">${g}</p><div class="b-card">${TAPE.filter((t) => t.group === g).map((t) => numRow(t, 1, true))}</div></section>`)}${nav(true, 'Save and continue')}`;
}
function slot(kind, label) {
  const mine = dr.photos[kind]?.url || dr.existing[kind]; const guide = dr.guides[kind];
  return html`<label class="slot ${mine ? 'has' : ''}"><input class="vh" type="file" accept="image/*" data-on="rvPhoto" data-kind="${kind}" data-body="1">
    ${mine ? html`<img src="${mine}" alt="${label} photo">` : guide ? html`<img class="guide" src="${guide}" alt="Previous ${label} photo">` : ''}
    <span class="slot-label">${icon('camera')} ${label}${!mine && guide ? ' (last time)' : ''}</span></label>`;
}
function stepPhotos() {
  return html`<div class="slots">${BODY.map((k) => slot(k, SLOT_LABEL[k]))}</div>
    <button class="b-chip btn ${dr.modest ? 'on' : ''}" data-act="rvModest" aria-pressed="${dr.modest}">Modest set (for Nu Skin challenge)</button>
    ${dr.modest ? html`<p class="b-sub">Modest set: the same four angles in modest clothing.</p><div class="slots">${MODEST.map((k) => slot(k, SLOT_LABEL[k.replace('modest_', '')] + ' (modest)'))}</div>` : ''}
    <ul class="b-card tick-list">${['Hold the phone at body height, level.', 'Keep the face in focus.', 'Stand in front of a plain wall.', 'Wear contrasting clothes that show the body shape.'].map((t) => html`<li class="b-row"><span class="dot"></span><span>${t}</span></li>`)}</ul>
    ${nav(true, 'Save and continue')}`;
}
const bad = (r) => (r.s.f === 'muscle' ? r.d < 0 : ['bmr', 'antioxidant'].includes(r.s.f) ? false : r.d > 0);
function stepNote() {
  const rows = [...OMRON, ...TAPE].map((s) => { const p = dr.prev[s.f]; const v = num(dr.vals[s.f]); return v !== null && p !== undefined && v !== p ? { s, d: v - p, now: v } : null; }).filter(Boolean);
  return html`<section class="stack-sm"><p class="b-sub grp-label">Changes since last time</p><div class="b-card">${rows.length ? rows.map((r) => html`<div class="b-row"><span class="grow b-label">${r.s.label}</span><span class="b-num b-label">${fmtNum(r.now, 1)}</span><span class="chg b-num ${bad(r) ? 'bad' : ''}">${fmtDelta(r.d, 1)}</span></div>`) : html`<div class="b-row"><span class="b-sub">No earlier numbers to compare with.</span></div>`}</div></section>
    <label class="field"><span>Coach note</span><textarea rows="5" data-on="rvNote" placeholder="What went well, and what to focus on next">${dr.note}</textarea></label>
    <label class="field"><span>Next review date</span><input type="date" value="${dr.next}" data-on="rvNext"></label>
    <div class="err" data-err hidden></div>
    <button class="b-btn" data-act="rvSend">Send to ${firstName(dr.c.full_name)}</button>
    <button class="b-btn ghost" data-act="rvPrev">Back</button>`;
}
const nav = (back_, label) => html`<div class="err" data-err hidden></div><button class="b-btn" data-act="rvNext">${label}</button>${dr.step > 0 ? html`<button class="b-btn ghost" data-act="rvPrev">Back</button>` : ''}`;

// ---------- input handling ----------
inputs.rvVal = (el) => {
  const f = el.dataset.f; dr.vals[f] = el.value.replace(',', '.');
  const spec = [...OMRON, ...TAPE].find((x) => x.f === f); const tape = !!el.dataset.tape;
  const box = document.querySelector(`[data-meta="${f}"]`);
  if (box && spec) box.innerHTML = String(meta(f, spec, spec.d ?? 1, tape));
  if (dr.ai[f]?.state === 'done') { delete dr.ai[f]; paintAi(f); } // typed over the AI number, so the badge goes
};
function paintAi(f) { const b = document.querySelector(`[data-ai="${f}"]`); if (b) b.innerHTML = String(aiLine(f)); }
function setVal(f, v) {
  dr.vals[f] = String(v);
  const inp = document.querySelector(`input[data-f="${f}"]`); if (inp) inp.value = String(v);
  const spec = OMRON.find((x) => x.f === f); const box = document.querySelector(`[data-meta="${f}"]`);
  if (box && spec) box.innerHTML = String(meta(f, spec, spec.d, false));
}
const reason = (e) => errMsg(e).replace(/\.+$/, '');
function applyAi(f, r, key) {
  if (!dr || dr.key !== key) return;
  const label = OMRON.find((o) => o.f === f).label;
  if (!r || r.error || r.value === null || r.value === undefined) { dr.ai[f] = { state: 'error', msg: `Couldn't read this photo: ${r?.error ? r.error.replace(/\.+$/, '') : 'no number found'}. Please type the number.` }; }
  else if (r.field && r.field !== f) { const other = OMRON.find((o) => o.f === r.field)?.label || r.field; dr.ai[f] = { state: 'error', msg: `Couldn't read this photo: it looks like the ${other} screen, not ${label}. Please type the number.` }; }
  else { setVal(f, r.value); dr.ai[f] = { state: 'done', conf: r.confidence }; }
  paintAi(f);
}
async function ensurePath(kind) {
  const p = dr.photos[kind];
  if (p) { if (!p.path) p.path = await api.uploadBlob(dr.c.id, p.blob); return p.path; }
  return dr.existingPath[kind] || '';
}
async function aiRead(f) {
  const key = dr.key; dr.ai[f] = { state: 'reading' }; paintAi(f);
  try {
    const path = await ensurePath('omron_' + f);
    if (!path) throw new Error('the photo is not saved yet');
    const res = await api.ai({ action: 'omron', client_id: dr.c.id, review_id: dr.reviewId || undefined, path, field: f });
    applyAi(f, res, key);
  } catch (e) { console.warn(e); if (dr && dr.key === key) { dr.ai[f] = { state: 'error', msg: `Couldn't read this photo: ${reason(e)}. Please type the number.` }; paintAi(f); } }
}
actions.rvAiAll = async (el) => {
  const key = dr.key; const fields = OMRON.map((o) => o.f).filter((f) => dr.photos['omron_' + f] || dr.existingPath['omron_' + f]);
  await busy(el, async () => {
    fields.forEach((f) => { dr.ai[f] = { state: 'reading' }; paintAi(f); });
    const items = [];
    for (const f of fields) {
      try { const path = await ensurePath('omron_' + f); if (path) items.push({ path, field: f }); else throw new Error('not saved'); }
      catch (e) { dr.ai[f] = { state: 'error', msg: `Couldn't read this photo: ${reason(e)}. Please type the number.` }; paintAi(f); }
    }
    if (!items.length) return;
    try {
      const res = await api.ai({ action: 'omron', client_id: dr.c.id, review_id: dr.reviewId || undefined, photo_paths: items });
      const by = new Map((res.results || []).map((x) => [x.path, x]));
      items.forEach((it) => applyAi(it.field, by.get(it.path), key));
    } catch (e) { items.forEach((it) => { if (dr && dr.key === key) { dr.ai[it.field] = { state: 'error', msg: `Couldn't read this photo: ${reason(e)}. Please type the number.` }; paintAi(it.field); } }); }
  });
};
inputs.rvNote = (el) => { dr.note = el.value; };
inputs.rvNext = (el) => { dr.next = el.value; };
inputs.rvPhoto = async (el) => {
  const f = el.files?.[0]; if (!f) return;
  try {
    const kind = el.dataset.kind; const body = !!el.dataset.body;
    // sizes chosen to stay on the free storage plan: body 1080 px (4:5), Omron and other screens 960 px
    const blob = await resizeImage(f, body ? { max: 1080, quality: 0.7, ratio45: true } : { max: 960, quality: 0.7 });
    if (dr.photos[kind]?.url) URL.revokeObjectURL(dr.photos[kind].url);
    dr.photos[kind] = { blob, url: URL.createObjectURL(blob), path: '', saved: false };
    paint();
    if (kind.startsWith('omron_')) aiRead(kind.slice(6)); // runs in the background; the badge and number appear when it is done
  } catch (e) { toast(errMsg(e), 'error'); }
};
actions.rvStep = (el) => { dr.step = Number(el.dataset.s); paint(); window.scrollTo(0, 0); };
actions.rvModest = () => { dr.modest = !dr.modest; paint(); };
actions.rvPrev = () => { dr.step = Math.max(0, dr.step - 1); paint(); window.scrollTo(0, 0); };
const showErr = (m) => { const e = document.querySelector('[data-err]'); if (e) { e.textContent = m; e.hidden = !m; } else if (m) toast(m, 'error'); };

// ---------- saving ----------
async function persist(final) {
  const c = dr.c; const payload = { client_id: c.id, kind: dr.kind, note: dr.note.trim() || null };
  FIELDS.forEach((f) => { payload[f] = num(dr.vals[f]); });
  const finishing = final && dr.status !== 'done';
  if (final) {
    if (payload.bmi === null && payload.weight !== null && c.height_cm) payload.bmi = Math.round((payload.weight / ((c.height_cm / 100) ** 2)) * 10) / 10;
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
  return { r, finishing };
}
actions.rvNext = async (el) => {
  await busy(el, async () => {
    showErr('');
    await persist(false);
    dr.step = Math.min(3, dr.step + 1); paint(); window.scrollTo(0, 0);
  }, (m) => showErr('Could not save this step: ' + m + ' Everything you entered is still here, so you can try again.'));
};
actions.rvSend = async (el) => {
  if (!dr.next) return showErr('Choose a date for the next review.');
  await busy(el, async () => {
    showErr('');
    const { finishing } = await persist(true);
    const fresh = await api.getReviews(dr.c.id);
    if (finishing && !fresh.some((r) => r.status === 'planned' && r.id !== dr.reviewId)) {
      await api.saveReview(null, { client_id: dr.c.id, kind: autoKind(dr.c, fresh), status: 'planned', review_date: dr.next, created_by: S.me.id });
    }
    if (finishing) api.notifyBg({ type: 'review_done', client_id: dr.c.id, target_id: dr.reviewId });
    const name = firstName(dr.c.full_name), id = dr.c.id;
    Object.values(dr.photos).forEach((p) => URL.revokeObjectURL(p.url));
    dr = null;
    toast(`Review sent to ${name}`);
    navigate('#/client/' + id);
  }, (m) => showErr('Could not send the review: ' + m + ' Everything you entered is still here, so you can try again.'));
};
