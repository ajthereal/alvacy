/* book.js - the paper TRME Monitoring Book in the app: /client/<id>/book.
   The screen looks like the book's sheet (Day 0 and weeks 1 to 12, the same rows in the same order). The coach
   either photographs the sheet (the AI fills the weeks in) or types a week from the book. Nothing is saved until
   the coach has looked at the numbers and taps Save. Each week becomes, or updates, one review, so the book, the
   13-week sheet, the charts and the client's own app all show the same numbers.
   Also: the book number and page of a client (clients.plan.book_no / book_page), set from here or from Setup.
   Exports bookView, bookRefSheet */
import { icon, html, raw, busy, toast, num, fmtNum, fmtDate, fmtDateY, today, firstName, resizeImage, errMsg, formError } from './util.js?v=6';
import * as api from './api.js?v=6';
import { S, actions, inputs, forms, back, setView, setDirty, sheet, confirmSheet, reroute } from './shell.js?v=6';
import { coachable } from './coach.js?v=6';
import { checkNumber } from './checks.js?v=6';
import { BOOK_ROWS, WEEKS, weekName, bookRef, savedWeeks, fromRead, planSave } from './bookdata.js?v=6';

let bk = null; // {c, reviews, weeks: {n: {date, vals, low}}, open, photo: {path, url}, reading, readError, info, useStart, source}
const key = () => 'book:' + bk.c.id;
const hasDraft = () => !!bk && Object.keys(bk.weeks).length > 0;
const onScreen = () => !!bk && S.route === `/client/${bk.c.id}/book`;
const mark = () => setDirty(key(), hasDraft() || bk.reading);

export async function bookView({ id }) {
  const c = coachable(await api.getClient(id));
  const reviews = await api.getReviews(id);
  if (bk?.c.id === id && (hasDraft() || bk.reading)) { Object.assign(bk, { c, reviews }); return view(); }
  bk = { c, reviews, weeks: {}, open: null, photo: null, reading: false, readError: '', info: {}, useStart: false, source: '' };
  return view();
}
const view = () => ({ html: render(), opts: { tab: 'clients', wide: true } });
function paint() {
  if (!onScreen()) return;
  const at = document.activeElement; const f = at?.dataset?.f; const caret = f ? at.selectionStart : null;
  S.keepScroll = true;
  setView(render(), { tab: 'clients', wide: true });
  const again = f && document.querySelector(`#main input[data-f="${f}"]`);
  if (again) { again.focus({ preventScroll: true }); try { again.setSelectionRange(caret, caret); } catch (e) { /* date input */ } }
}

// ---------- numbers shown in the grid ----------
const start = () => (bk.useStart && bk.weeks[0]?.date) || bk.c.start_date;
const saved = () => savedWeeks(bk.c, bk.reviews, start());
function cell(n, f) {
  const d = bk.weeks[n]; const s = saved()[n];
  if (f === 'muscle_kg' || f === 'fat_kg') {
    const w = num(value(n, 'weight')); const p = num(value(n, f === 'muscle_kg' ? 'muscle' : 'body_fat'));
    return { v: w !== null && p !== null ? Math.round(w * p / 10) / 10 : null, auto: true };
  }
  if (f === 'date') return { v: d?.date || s?.review_date || null, draft: !!d?.date && d.date !== s?.review_date };
  if (d && d.vals[f] !== undefined) return { v: d.vals[f] === '' ? null : Number(String(d.vals[f]).replace(',', '.')), draft: true, low: d.low?.includes(f) };
  return { v: s ? num(s[f]) : null };
}
const value = (n, f) => cell(n, f).v;
const changedWeeks = () => Object.keys(bk.weeks).map(Number);

// ---------- rendering ----------
function grid() {
  const rows = [{ f: 'date', label: 'Date' }, ...BOOK_ROWS];
  const weeks = Array.from({ length: WEEKS }, (_, n) => n);
  return html`<div class="sheet-scroll book-grid"><table class="sheet"><thead><tr><th scope="col">Week</th>${weeks.map((n) => html`<th scope="col">
      <button type="button" class="wk ${bk.open === n ? 'on' : ''} ${bk.weeks[n] ? 'drafted' : ''}" data-act="bkOpen" data-n="${n}" aria-label="${bk.open === n ? 'Close' : 'Type'} ${weekName(n)}">${n === 0 ? 'Day 0' : n}</button></th>`)}</tr></thead>
    <tbody>${rows.map((r) => html`<tr><th scope="row">${r.label}</th>${weeks.map((n) => {
    const x = cell(n, r.f);
    const text = x.v === null || x.v === undefined || Number.isNaN(x.v) ? '' : r.f === 'date' ? fmtDate(x.v) : fmtNum(x.v, r.d);
    return html`<td class="b-num ${x.auto ? 'auto' : ''} ${x.draft ? 'draft' : ''} ${x.low ? 'unsure' : ''}">${text}</td>`;
  })}</tr>`)}</tbody></table></div>`;
}

function weekForm(n) {
  const d = bk.weeks[n] || { date: '', vals: {}, low: [] };
  const s = saved()[n];
  const date = d.date || s?.review_date || '';
  const line = (r) => {
    if (r.auto) { const v = value(n, r.f); return html`<div class="rv-row"><span class="grow b-label">${r.label}</span><span class="b-num auto-val">${v === null ? '-' : fmtNum(v, r.d)}</span></div>`; }
    const typed = d.vals[r.f]; const shown = typed !== undefined ? typed : s && num(s[r.f]) !== null ? String(num(s[r.f])) : '';
    const chk = typed !== undefined && typed !== '' ? checkNumber(r.f, typed, null) : null;
    const low = d.low?.includes(r.f);
    return html`<div class="rv-row"><label class="grow b-label" for="bk-${r.f}">${r.label}${low ? html` <span class="ai-badge bad">Check this one</span>` : ''}</label>
      <input id="bk-${r.f}" class="numin ${low || chk?.hard ? 'check' : ''}" inputmode="decimal" autocomplete="off" data-on="bkVal" data-f="${r.f}" value="${shown}">
      ${chk?.hard ? html`<div class="rv-warn" role="alert"><span class="grow">${chk.msg}</span></div>` : ''}</div>`;
  };
  return html`<section class="b-card pad stack-sm book-week" aria-label="${weekName(n)}">
    <div class="row-between"><h2 class="b-title">${weekName(n)}</h2><span class="b-sub">${s ? 'Saved ' + fmtDateY(s.review_date) : 'Nothing saved yet'}</span></div>
    <label class="field"><span>Date in the book</span><input type="date" data-on="bkDate" value="${date}" max="${today()}"></label>
    <div class="b-card inner">${BOOK_ROWS.map(line)}</div>
    <div class="two">${n > 0 ? html`<button type="button" class="b-btn ghost" data-act="bkOpen" data-n="${n - 1}">${icon('back')} ${weekName(n - 1)}</button>` : html`<span></span>`}
      ${n < WEEKS - 1 ? html`<button type="button" class="b-btn ghost" data-act="bkOpen" data-n="${n + 1}">${weekName(n + 1)} ›</button>` : html`<span></span>`}</div>
    <button type="button" class="b-btn ghost quiet" data-act="bkOpen" data-n="${n}">Close this week</button>
  </section>`;
}

function photoBlock() {
  if (bk.reading) return html`<div class="b-card pad book-read" role="status">${bk.photo?.url ? html`<img class="book-thumb" src="${bk.photo.url}" alt="The sheet photo">` : ''}<p class="b-label"><span class="spin sm"></span> Reading the sheet</p><p class="b-sub">This takes a few seconds. Nothing is saved until you check it.</p></div>`;
  if (bk.readError) return html`<div class="warn-card stack-sm book-fail" role="alert"><span class="grow">${bk.readError}</span>
    <div class="two">${bk.photo?.path ? html`<button type="button" class="b-btn small" data-act="bkReread">Read again</button>` : ''}<button type="button" class="b-btn ghost small" data-act="bkOpen" data-n="${firstEmpty()}">Type it instead</button></div></div>`;
  return '';
}
const firstEmpty = () => { const s = saved(); for (let n = 0; n < WEEKS; n++) if (!s[n] && !bk.weeks[n]) return n; return 0; };

function startChoice() {
  const d0 = bk.weeks[0]?.date;
  if (!d0 || d0 === bk.c.start_date) return '';
  const coachRows = bk.reviews.filter((r) => r.kind !== 'self');
  return html`<label class="b-card pad check-row"><input type="checkbox" data-on="bkStart" ${bk.useStart ? raw('checked') : ''}>
    <span><span class="b-label block">Use ${fmtDateY(d0)} from the book as the start date</span><span class="b-sub block">The app now starts ${firstName(bk.c.full_name)} on ${fmtDateY(bk.c.start_date)}. ${coachRows.length ? 'Weeks already saved move with it.' : 'The day counter and weeks follow the book.'}</span></span></label>`;
}

function render() {
  const c = bk.c; const ref = bookRef(c); const n = changedWeeks().length;
  const pick = (cls, label) => html`<label class="${cls}"><input class="vh" type="file" accept="image/*" data-on="bkPhoto" aria-label="${label}">${icon('camera')} ${label}</label>`;
  const unsure = changedWeeks().some((w) => bk.weeks[w].low?.length || bk.weeks[w].unsure);
  return html`${back(`#/client/${c.id}/numbers`, c.full_name)}
    <div class="sheet-head"><h1 class="b-title">Monitoring <em>book</em></h1>
      <p class="b-sub">${c.full_name} · ${ref || 'No book page yet'} · <button type="button" class="linkbtn" data-act="bkRef">${ref ? 'Change' : 'Add book and page'}</button></p></div>
    ${photoBlock()}
    ${n ? html`<div class="b-card pad stack-sm book-banner">
        <p class="b-label"><b>${bk.source === 'photo' ? `Read ${n} ${n === 1 ? 'week' : 'weeks'} from the photo.` : `${n} ${n === 1 ? 'week' : 'weeks'} typed.`}</b> Nothing is saved yet.</p>
        <p class="b-sub">${bk.source === 'photo' ? 'Check the numbers against the book. ' : ''}${unsure ? 'Orange boxes are numbers the app was not sure of. ' : ''}Tap a week to change it.</p></div>`
    : html`<div class="two book-start">${pick('b-btn', 'Photograph the sheet')}<button type="button" class="b-btn ghost" data-act="bkOpen" data-n="${firstEmpty()}">Type from the book</button></div>
      <p class="b-sub">Take the photo straight on, with the whole sheet in the picture. You check every number before anything is saved.</p>`}
    ${grid()}
    <p class="b-sub">Tap a week number to type or change that week. Muscle kg and body fat kg are worked out from the weight.</p>
    ${bk.open !== null ? weekForm(bk.open) : ''}
    ${startChoice()}
    ${n ? html`<div class="err" data-err role="alert" hidden></div>
      <div class="save-bar"><button type="button" class="b-btn" data-act="bkSave">Save ${n} ${n === 1 ? 'week' : 'weeks'}</button>
      <button type="button" class="b-btn ghost" data-act="bkDiscard">Discard</button>${bk.source === 'photo' ? '' : pick('b-btn ghost', 'Photograph the sheet')}</div>` : ''}`;
}

// ---------- typing ----------
function draftOf(n) {
  if (!bk.weeks[n]) bk.weeks[n] = { date: '', vals: {}, low: [] };
  return bk.weeks[n];
}
actions.bkOpen = (el) => {
  const n = Number(el.dataset.n);
  bk.open = bk.open === n && el.closest('thead, .book-week .quiet') ? null : n;
  if (!bk.source) bk.source = 'typed';
  paint();
  if (bk.open !== null) setTimeout(() => document.querySelector('.book-week')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
};
inputs.bkVal = (el) => {
  const n = bk.open; const f = el.dataset.f; const d = draftOf(n);
  const s = saved()[n]; const before = s && num(s[f]) !== null ? String(num(s[f])) : '';
  if (el.value.trim() === before && !d.low.includes(f)) delete d.vals[f]; else d.vals[f] = el.value.trim();
  d.low = d.low.filter((x) => x !== f); // typed over, so it is the coach's number now
  if (!Object.keys(d.vals).length && !d.date) delete bk.weeks[n];
  mark(); paint();
};
inputs.bkDate = (el) => {
  const n = bk.open; const d = draftOf(n); const s = saved()[n];
  d.date = el.value && el.value !== s?.review_date ? el.value : '';
  if (!Object.keys(d.vals).length && !d.date) delete bk.weeks[n];
  mark(); paint();
};
inputs.bkStart = (el) => { bk.useStart = el.checked; paint(); };

// ---------- photo ----------
inputs.bkPhoto = async (el) => {
  const file = el.files?.[0]; el.value = '';
  if (!file) return;
  bk.reading = true; bk.readError = ''; bk.photo = null; mark(); paint();
  try {
    const blob = await resizeImage(file, { max: 2200, quality: 0.85 });
    bk.photo = { url: URL.createObjectURL(blob) }; paint();
    const path = await api.uploadBlob(bk.c.id, blob);
    bk.photo.path = path;
    try { await api.insertPhoto({ client_id: bk.c.id, kind: 'book', path, created_by: S.me.id }); }
    catch (e) { console.warn('The book photo was not filed:', e); }
  } catch (e) {
    bk.reading = false; bk.readError = 'The photo could not be saved: ' + errMsg(e).replace(/\.+$/, '') + '. Try again, or type the numbers.';
    mark(); paint(); return;
  }
  await read();
};
actions.bkReread = () => read();
async function read() {
  const id = bk.c.id; const mine = bk;
  bk.reading = true; bk.readError = ''; mark(); paint();
  try {
    const out = await api.readBook(id, mine.photo.path, mine.c.start_date);
    if (mine !== bk) return;
    const got = fromRead(out, mine.c);
    const weeks = Object.keys(got.weeks);
    if (!weeks.length) throw new Error('No filled-in week was found on this photo. Take it again straight on, with the whole sheet in the picture');
    weeks.forEach((n) => {
      const r = got.weeks[n]; const d = draftOf(Number(n)); const s = saved()[n];
      // what the coach typed stays; a number equal to the saved one is not a change
      Object.entries(r.vals).forEach(([f, v]) => {
        if (d.vals[f] !== undefined) return;
        if (s && num(s[f]) !== null && num(s[f]) === Number(v)) return;
        d.vals[f] = v; if (r.low.includes(f)) d.low.push(f);
      });
      if (!d.date && r.date && r.date !== s?.review_date) d.date = r.date;
      d.unsure = r.unsure;
      if (!Object.keys(d.vals).length && !d.date) delete bk.weeks[n];
    });
    bk.info = got.info; bk.source = 'photo';
    if (!changedWeeks().length) toast('The photo shows the same numbers the app already has.');
    const d0 = bk.weeks[0]?.date;
    bk.useStart = !!d0 && d0 !== bk.c.start_date && !bk.reviews.some((r) => r.kind !== 'self' && r.status === 'done');
  } catch (e) {
    if (mine !== bk) return;
    bk.readError = 'Could not read the sheet: ' + errMsg(e).replace(/\.+$/, '') + '. Your photo is kept. Read it again, or type the numbers.';
  } finally {
    if (mine === bk) { bk.reading = false; mark(); paint(); }
  }
}

// ---------- saving ----------
actions.bkDiscard = async () => {
  if (!await confirmSheet({ title: 'Discard these numbers?', text: 'Nothing from this screen is saved. Numbers saved before stay as they are.', yes: 'Discard', no: 'Keep them', danger: true })) return;
  const c = bk.c; bk.weeks = {}; bk.open = null; bk.readError = ''; bk.useStart = false; bk.source = '';
  setDirty('book:' + c.id, false); paint();
};
actions.bkSave = async (el) => {
  const box = document.querySelector('#main [data-err]');
  const show = (m) => { if (box) { box.textContent = m; box.hidden = !m; } };
  const s0 = start();
  const plan = planSave({ client: bk.c, reviews: bk.reviews, weeks: bk.weeks, start: s0, me: S.me.id, today: today() });
  if (plan.errors.length) { show(plan.errors.map((e) => e.msg).join(' ')); bk.open = plan.errors[0].week; return paint(); }
  show('');
  await busy(el, async () => {
    const done = []; let failed = null;
    if (s0 !== bk.c.start_date) {
      try { bk.c = await api.updateClient(bk.c.id, { start_date: s0 }); }
      catch (e) { show('Nothing was saved. The start date could not be changed: ' + errMsg(e)); return; }
    }
    for (const op of plan.ops) {
      try { await api.saveReview(op.op === 'update' ? op.id : null, op.row); done.push(op.week); delete bk.weeks[op.week]; }
      catch (e) { failed = { week: op.week, msg: errMsg(e) }; break; }
    }
    // weeks with nothing to change are done too
    Object.keys(bk.weeks).map(Number).filter((n) => !plan.ops.some((o) => o.week === n)).forEach((n) => delete bk.weeks[n]);
    bk.reviews = await api.getReviews(bk.c.id).catch(() => bk.reviews);
    bk.useStart = false; bk.open = failed ? failed.week : null;
    if (!hasDraft()) { bk.source = ''; bk.readError = ''; }
    mark(); paint();
    if (failed) show(`${done.length ? `Saved ${done.map(weekName).join(', ')}. ` : ''}${weekName(failed.week)} was not saved: ${failed.msg} The rest is still here, try Save again.`);
    else toast(done.length ? `Saved ${done.length} ${done.length === 1 ? 'week' : 'weeks'}` : 'Nothing had changed');
  }, (m) => show('Not saved: ' + m));
};

// ---------- book number and page ----------
export function bookRefSheet(c, after) {
  const p = c.plan || {};
  sheet(html`<h2 class="sheet-title">Book and <em>page</em></h2>
    <p class="b-lede">Where ${firstName(c.full_name)}'s sheet is in your paper book, so the paper and the app always match.</p>
    <form class="stack-sm" data-form="bookref" data-id="${c.id}" novalidate><div class="err" data-err role="alert" hidden></div>
      <div class="two"><label class="field"><span>Book number</span><input name="no" inputmode="numeric" autocomplete="off" maxlength="12" value="${p.book_no ?? ''}" placeholder="3"></label>
      <label class="field"><span>Page</span><input name="page" inputmode="numeric" autocomplete="off" maxlength="12" value="${p.book_page ?? ''}" placeholder="12"></label></div>
      <button class="b-btn" type="submit">Save</button></form>
    <button type="button" class="b-btn ghost" data-act="sheetClose">Close</button>`);
  refDone = after;
}
let refDone = null;
actions.bkRef = () => bookRefSheet(bk.c, (c) => { bk.c = c; paint(); });
forms.bookref = async (form) => {
  const no = form.elements.no.value.trim(); const page = form.elements.page.value.trim();
  if (/[<>]/.test(no + page)) return formError(form, 'Use only letters and numbers.');
  formError(form, '');
  await busy(form.querySelector('[type=submit]'), async () => {
    const c = await api.mergePlan(form.dataset.id, { book_no: no || null, book_page: page || null });
    form.closest('.sheet-panel').querySelector('[data-act="sheetClose"]').click();
    toast(no || page ? `Saved: ${bookRef(c)}` : 'Book and page cleared');
    if (refDone) refDone(c); else reroute();
  }, (m) => formError(form, 'Not saved: ' + m));
};
