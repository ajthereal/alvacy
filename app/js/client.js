/* client.js - the client app: Today checklist, Meals feed + logging, Progress, Self-check, Coach tab. */
import { icon, html, raw, busy, toast, num, fmtNum, fmtDelta, fmtDate, fmtDateY, fmtTime, dateOfIso, today, dayNumber, partOfDay, daysBetween, addDays, waLink, firstName, resizeImage, errMsg, esc } from './util.js';
import * as api from './api.js';
import { S, setView, actions, inputs, forms, back, avatar, chip, lede, navigate, reroute, errorCard } from './shell.js';
import { buildChecklist, isLifestyle, shownReorder, METRICS, series, firstLast, lineChart, buildSheet, TAPE, OMRON, previousValues, KIND_LABEL } from './plan.js';
import { photoImg, REACTIONS, SLOT, sheetTable, plateBar, runPlate, plateJobs } from './shared.js';
import { pushCard } from './push.js';

// =================== TODAY ===================
let td = null; // {client, items, done:Set, lastWeigh}
export async function todayView() {
  const c = S.client;
  const [rows, reviews, pc] = await Promise.all([api.getChecklist(c.id, today()), api.getReviews(c.id), pushCard()]);
  const last = reviews.filter((r) => r.status === 'done' && num(r.weight) !== null).pop();
  td = { done: new Set(rows.filter((r) => r.done).map((r) => r.item)), lastWeigh: last?.review_date || null, pushCard: pc };
  return todayPage();
}
function todayPage() {
  const c = S.client, day = dayNumber(c), groups = buildChecklist(c);
  const items = groups.flatMap((g) => g.items);
  const done = items.filter((i) => td.done.has(i.key)).length;
  const next = items.find((i) => !td.done.has(i.key));
  const over = day > 90;
  const title = over ? html`Day 90 <em>done</em>.` : html`Day ${day}, <em>${partOfDay()}</em>.`;
  const ledeText = !items.length ? ['Nothing is planned today.', ''] : next ? [`${done} of ${items.length} done today.`, `${next.name} is next.`] : [`${done} of ${items.length} done today.`, 'Everything is ticked. Nice work.'];
  const weighDays = td.lastWeigh ? daysBetween(td.lastWeigh, today()) : null;
  return { html: html`
    <h1 class="b-display">${title}</h1>
    ${lede(...ledeText)}
    ${td.pushCard || ''}
    ${(c.plan || {}).cold_water ? html`<div class="chips">${chip('Cold water only', 'orange')}</div>` : ''}
    ${isLifestyle(c) ? lifestyleInfo(c) : ''}
    ${groups.map((g) => html`<section class="stack-sm"><p class="b-sub grp-label">${g.name}</p>
      <div class="b-card">${g.items.map((i) => html`<button class="b-row check-row ${td.done.has(i.key) ? 'done' : ''}" data-act="tick" data-key="${i.key}" role="checkbox" aria-checked="${td.done.has(i.key)}"><span class="tick">${raw('<svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>')}</span><span class="grow"><span class="b-label">${i.name}</span><span class="b-sub block">${i.dose}</span></span></button>`)}
      ${g.notes.map((n) => html`<div class="b-row note-row"><span class="dot"></span><span class="grow"><span class="b-label">${n.name}</span><span class="b-sub block">${n.dose}</span></span></div>`)}</div></section>`)}
    <a class="b-card b-row linkrow" href="#/self-check"><span class="grow"><span class="b-label"><b>Weekly weigh-in</b></span><span class="b-sub block">${weighDays === null ? 'Log your weight once a week.' : weighDays === 0 ? 'Logged today.' : `Last logged ${weighDays} day${weighDays > 1 ? 's' : ''} ago. Log your weight.`}</span></span><span class="chev">›</span></a>`, opts: { tab: 'today' } };
}
function lifestyleInfo(c) {
  const date = shownReorder(c);
  return html`<div class="b-card pad"><p class="b-label"><b>Lifestyle plan</b></p><p class="b-sub">LifePak and Marine Omega every day keep your results steady.</p><p class="b-sub">Next reorder: ${fmtDateY(date)}. Message your coach a week before.</p></div>`;
}
actions.tick = async (el) => {
  const key = el.dataset.key; const on = !td.done.has(key);
  on ? td.done.add(key) : td.done.delete(key);
  S.keepScroll = true; paint(todayPage());
  try { await api.setCheck(S.client.id, today(), key, on); }
  catch (e) { on ? td.done.delete(key) : td.done.add(key); S.keepScroll = true; paint(todayPage()); toast('Could not save that tick: ' + errMsg(e), 'error'); }
};
const paint = (v) => setView(v.html, v.opts);

// =================== MEALS ===================
const meal = { open: false, blob: null, url: '', slot: '', caption: '', path: '', busyPhoto: false };
const guessSlot = () => { const h = new Date().getHours(); return h < 10 ? 'breakfast' : h < 15 ? 'lunch' : h < 18 ? 'snack' : 'dinner'; };
export async function mealsView() {
  const c = S.client;
  const [posts, reactions, comments] = await Promise.all([api.getPosts(c.id), api.getReactions(c.id), api.getComments(c.id)]);
  let urls = {};
  try { urls = await api.signedUrls(posts.map((p) => p.photo_path)); } catch (e) { toast(errMsg(e), 'error'); }
  if (!meal.slot) meal.slot = guessSlot();
  return { html: html`
    <h1 class="b-display">Your <em>meals</em>.</h1>
    ${lede('Photograph what you eat.', 'No calorie counting. Your coach replies and cheers you on.')}
    ${meal.open ? mealForm() : html`<button class="b-btn" data-act="mealOpen">Log a meal</button>`}
    <div class="stack">${posts.length ? posts.map((p) => {
      const rs = reactions.filter((r) => r.post_id === p.id); const n = comments.filter((x) => x.post_id === p.id).length;
      return html`<a class="b-card post-card" href="#/post/${p.id}">${photoImg(urls[p.photo_path], 'Meal photo', 'feed-img')}
        <div class="pad-sm"><div class="between"><span class="b-label"><b>${SLOT[p.slot] || 'Meal'}</b></span><span class="b-sub">${fmtDate(dateOfIso(p.created_at))} ${fmtTime(p.created_at)}</span></div>
        ${p.caption ? html`<p class="b-sub">${p.caption}</p>` : ''}
        ${p.plate ? plateBar(p.plate, { compact: true }) : plateJobs.get(p.id)?.state === 'failed' ? html`<p class="b-sub">Plate check unavailable: ${String(plateJobs.get(p.id).reason).replace(/\.+$/, '')}. Open the meal to try again.</p>` : ''}
        <div class="chips">${rs.length ? REACTIONS.filter((r) => rs.some((x) => x.kind === r.kind)).map((r) => chip(`${r.label} ${rs.filter((x) => x.kind === r.kind).length}`, 'teal')) : ''}${chip(n ? `${n} comment${n > 1 ? 's' : ''}` : 'No comments yet', 'fill')}</div></div></a>`;
    }) : html`<div class="b-card pad empty"><p class="b-label"><b>No meals yet.</b></p><p class="b-sub">Tap Log a meal after your next plate.</p></div>`}</div>`, opts: { tab: 'meals' } };
}
function mealForm() {
  return html`<form class="b-card pad stack" data-form="meal" novalidate><div class="err" data-err hidden></div>
    <label class="photo-pick ${meal.url ? 'has' : ''}"><input class="vh" type="file" accept="image/*" data-on="mealFile">${meal.url ? html`<img src="${meal.url}" alt="Your meal photo">` : html`<span>${icon2('camera')}<b>Take a photo</b><small>or choose one from your gallery</small></span>`}</label>
    <div class="chips" role="group" aria-label="Meal slot">${['breakfast', 'lunch', 'dinner', 'snack'].map((s) => html`<button type="button" class="b-chip btn ${meal.slot === s ? 'on' : ''}" data-act="mealSlot" data-slot="${s}">${SLOT[s]}</button>`)}</div>
    <label class="field"><span>Caption (optional)</span><input name="caption" value="${meal.caption}" data-on="mealCaption" maxlength="200" placeholder="How was it?"></label>
    <button class="b-btn" type="submit">Post meal</button><button class="b-btn ghost" type="button" data-act="mealCancel">Cancel</button></form>`;
}
const icon2 = icon;
actions.mealOpen = () => { meal.open = true; meal.slot = guessSlot(); reroute(); };
actions.mealCancel = () => { Object.assign(meal, { open: false, blob: null, url: '', caption: '', path: '' }); reroute(); };
actions.mealSlot = (el) => { meal.slot = el.dataset.slot; S.keepScroll = true; reroute(); };
inputs.mealCaption = (el) => { meal.caption = el.value; };
inputs.mealFile = async (el) => {
  const f = el.files?.[0]; if (!f) return;
  try { meal.blob = await resizeImage(f, { max: 640, quality: 0.6 }); meal.path = ''; if (meal.url) URL.revokeObjectURL(meal.url); meal.url = URL.createObjectURL(meal.blob); S.keepScroll = true; reroute(); }
  catch (e) { toast(errMsg(e), 'error'); }
};
forms.meal = async (form) => {
  const err = (m) => { const e = form.querySelector('[data-err]'); e.textContent = m; e.hidden = !m; };
  if (!meal.blob) return err('Add a photo of your meal first.');
  err('');
  await busy(form.querySelector('[type=submit]'), async () => {
    const cid = S.client.id;
    if (!meal.path) meal.path = await api.uploadBlob(cid, meal.blob);
    const post = await api.insertPost({ client_id: cid, author_id: S.me.id, kind: 'meal', slot: meal.slot, photo_path: meal.path, caption: meal.caption.trim() || null });
    try { await api.insertPhoto({ client_id: cid, post_id: post.id, kind: 'meal', path: meal.path, created_by: S.me.id }); } catch (e) { console.warn(e); }
    api.notifyBg({ type: 'post', client_id: cid, target_id: post.id });
    runPlate(post.id); // background AI plate check; the card updates when it finishes
    Object.assign(meal, { open: false, blob: null, url: '', caption: '', path: '' });
    toast('Meal posted');
    reroute();
  }, (m) => err('Could not post your meal: ' + m + ' Your photo and caption are still here, so you can try again.'));
};

// =================== PROGRESS ===================
const prog = { metric: 'weight', view: 'chart' };
const GOOD_DOWN = { weight: true, body_fat: true, navel: true, visceral: true, body_age: true, muscle: false };
export async function progressView() {
  const c = S.client; const reviews = await api.getReviews(c.id);
  return progressPage(c, reviews);
}
export function progressBody(c, reviews) {
  const w = firstLast(reviews, 'weight'); const m = METRICS[prog.metric];
  const delta = w.n > 1 ? Number((w.last - w.first).toFixed(1)) : null;
  const tile = (f, label, unit, d) => {
    const x = firstLast(reviews, f); const ch = x.n > 1 ? x.last - x.first : null;
    const good = ch !== null && ch !== 0 && (GOOD_DOWN[f] ? ch < 0 : ch > 0);
    return html`<div class="b-card tile"><span class="b-sub">${label}</span><span class="tile-v b-num">${x.last === null ? '-' : fmtNum(x.last, d)}<small>${x.last === null ? '' : ' ' + unit}</small></span>${ch !== null ? chip(`${fmtDelta(ch, d)} since start`, good ? 'teal' : ch === 0 ? 'fill' : 'orange') : html`<span class="b-sub">${x.n ? 'First reading' : 'Not measured yet'}</span>`}</div>`;
  };
  return html`
    ${delta !== null ? html`<h1 class="b-display"><span class="b-num">${Math.abs(delta).toFixed(1)} kg</span> <em>${delta < 0 ? 'down' : delta > 0 ? 'up' : 'no change'}</em></h1>${lede(`Since your kickstart on ${fmtDate(reviews.find((r) => r.status === 'done' && num(r.weight) !== null)?.review_date)}.`, `Now ${fmtNum(w.last)} kg.`)}`
      : html`<h1 class="b-display">Your numbers <em>start here</em>.</h1>${lede('Your first review sets the baseline.', 'After that you will see every change.')}`}
    <div class="chips scroll-x" role="group" aria-label="View">
      <button class="b-chip btn ${prog.view === 'chart' ? 'on' : ''}" data-act="progView" data-v="chart">Chart</button>
      <button class="b-chip btn ${prog.view === 'sheet' ? 'on' : ''}" data-act="progView" data-v="sheet">Weekly sheet</button></div>
    ${prog.view === 'chart' ? html`
      <div class="chips scroll-x" role="group" aria-label="Metric">${Object.entries(METRICS).map(([k, v]) => html`<button class="b-chip btn ${prog.metric === k ? 'on' : ''}" data-act="progMetric" data-m="${k}">${v.label}</button>`)}</div>
      <div class="b-card pad">${lineChart(series(reviews, m.f), m.unit, m.d)}<p class="b-sub legend"><span class="lgd fill"></span> Coach review <span class="lgd hollow"></span> Your self-check</p></div>
      <div class="tiles">${tile('weight', 'Weight', 'kg', 1)}${tile('body_fat', 'Body fat', '%', 1)}${tile('muscle', 'Muscle', '%', 1)}${tile('navel', 'Waist at navel', 'cm', 1)}${tile('visceral', 'Visceral fat', '', 0)}${tile('body_age', 'Body age', '', 0)}</div>`
      : sheetTable(buildSheet(c, reviews))}`;
}
function progressPage(c, reviews) {
  return { html: html`${progressBody(c, reviews)}<a class="b-btn ghost" href="#/compare">Compare photos</a><a class="b-btn" href="#/self-check">Self-check</a>`, opts: { tab: 'progress', wide: prog.view === 'sheet' } };
}
actions.progView = (el) => { prog.view = el.dataset.v; S.keepScroll = true; reroute(); };
actions.progMetric = (el) => { prog.metric = el.dataset.m; S.keepScroll = true; reroute(); };

// =================== SELF-CHECK ===================
const SC_ORDER = ['waist_p5', 'navel', 'hips_m5', 'hips_m10', 'arm', 'thigh', 'calf'];
const SC_HELP = {
  waist_p5: ['Stand relaxed and breathe out.', 'Find your navel, then measure 5 cm above it.', 'Keep the tape flat and snug, not tight.'],
  navel: ['Stand relaxed and breathe out.', 'Wrap the tape around your waist level with your navel.', 'Keep the tape flat and snug, not tight.'],
  hips_m5: ['Stand relaxed with your feet together.', 'Measure 5 cm below your navel.', 'Keep the tape level all the way round.'],
  hips_m10: ['Stand relaxed with your feet together.', 'Measure 10 cm below your navel.', 'Keep the tape level all the way round.'],
  arm: ['Let your arm hang relaxed at your side.', 'Find the elbow and measure 12 cm above it.', 'Always use the same arm. Do not squeeze.'],
  thigh: ['Stand with your weight on both feet.', 'Measure 15 cm above the top of your knee.', 'Always use the same leg. Keep the tape level.'],
  calf: ['Stand with your weight on both feet.', 'Measure 10 cm below the bottom of your knee.', 'Always use the same leg. Keep the tape level.'],
};
const MARK = { waist_p5: [106, 70, 130], navel: [120, 68, 132], hips_m5: [132, 66, 134], hips_m10: [144, 64, 136], arm: [96, 36, 62], thigh: [186, 74, 126], calf: [226, 76, 122] };
function bodySvg(f) {
  const [y, x1, x2] = MARK[f];
  return raw(`<svg class="body-svg" viewBox="0 0 200 260" aria-hidden="true"><g fill="none" stroke="#172554" stroke-opacity=".45" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><circle cx="100" cy="28" r="16"/><path d="M72 58q28-8 56 0l10 62q-8 22-12 42H74q-4-20-12-42z"/><path d="M66 62L44 138M134 62l22 76"/><path d="M76 162l4 92h16l4-92M104 162l4 92h16l4-92" transform="translate(-4 0)"/></g><line x1="${x1}" x2="${x2}" y1="${y}" y2="${y}" stroke="#EA580C" stroke-width="3" stroke-dasharray="5 4" stroke-linecap="round"/><circle cx="${x1}" cy="${y}" r="4" fill="#EA580C"/><circle cx="${x2}" cy="${y}" r="4" fill="#EA580C"/></svg>`);
}
const self = { step: 0, vals: {} };
export async function selfCheckView() {
  const reviews = await api.getReviews(S.client.id);
  const prev = previousValues(reviews);
  const steps = 1 + SC_ORDER.length;
  const head = html`${back('#/progress', 'Cancel')}${self.step > 0 ? html`<div class="chips"><span class="b-chip fill">Tape ${self.step} of ${SC_ORDER.length}</span></div>` : ''}`;
  let body;
  if (self.step === 0) {
    body = html`<h1 class="b-title">Your <em>Omron</em> numbers</h1>${lede('All optional.', 'Step on your Omron scale and type what it shows. Skip anything you do not have.')}
      <div class="b-card">${OMRON.map((o) => html`<label class="b-row num-row"><span class="grow"><span class="b-label">${o.label}${o.unit ? ', ' + o.unit : ''}</span><span class="b-sub block">${prev[o.f] != null ? 'Last ' + fmtNum(prev[o.f], o.d) : 'No reading yet'}</span></span><input class="numin" inputmode="decimal" data-on="scVal" data-f="${o.f}" value="${self.vals[o.f] ?? ''}" aria-label="${o.label}"></label>`)}</div>`;
  } else {
    const f = SC_ORDER[self.step - 1]; const t = TAPE.find((x) => x.f === f);
    body = html`<h1 class="b-title"><em>${t.label}</em></h1><div class="b-card pad center">${bodySvg(f)}</div>
      <ol class="b-card steps">${SC_HELP[f].map((s) => html`<li class="b-row">${s}</li>`)}</ol>
      <label class="b-card b-row num-row"><span class="grow"><span class="b-label">Your measurement, cm</span><span class="b-sub block">${prev[f] != null ? 'Last ' + fmtNum(prev[f]) + ' cm' : 'No measurement yet'}</span></span><input class="numin" inputmode="decimal" data-on="scVal" data-f="${f}" value="${self.vals[f] ?? ''}" aria-label="${t.label}"></label>`;
  }
  const last = self.step === steps - 1;
  return { html: html`${head}${body}<div class="err" data-err hidden></div>
    ${self.step === 0 ? html`<button class="b-btn" data-act="scSave">Save</button><button class="b-btn ghost" data-act="scNext">Add tape measurements</button>`
      : html`<button class="b-btn" data-act="${last ? 'scSave' : 'scNext'}">${last ? 'Save self-check' : 'Next'}</button>
    ${last ? '' : html`<button class="b-btn ghost" data-act="scSave">Save and finish</button>`}
    <button class="b-btn ghost" data-act="scBack">Back</button>`}`, opts: { flow: true } };
}
inputs.scVal = (el) => { self.vals[el.dataset.f] = el.value.replace(',', '.'); };
actions.scNext = () => { self.step++; reroute(); };
actions.scBack = () => { self.step--; reroute(); };
actions.scSave = async (el) => {
  const row = { client_id: S.client.id, kind: 'self', status: 'done', review_date: today(), created_by: S.me.id };
  let n = 0; Object.entries(self.vals).forEach(([k, v]) => { const x = num(v); if (x !== null) { row[k] = x; n++; } });
  const showErr = (m) => { const e = document.querySelector('[data-err]'); if (e) { e.textContent = m; e.hidden = false; } else toast(m, 'error'); };
  if (!n) return showErr('Enter at least one number before saving.');
  await busy(el, async () => {
    await api.saveReview(null, row);
    self.step = 0; self.vals = {};
    toast('Self-check saved');
    navigate('#/progress');
  }, (m) => showErr('Could not save your self-check: ' + m + ' Your numbers are still here, try again.'));
};

// =================== COACH TAB ===================
export async function coachTabView() {
  const c = S.client;
  const [helpers, reviews] = await Promise.all([api.getHelpers([c.id]), api.getReviews(c.id)]);
  const ids = [c.main_coach_id, ...helpers.map((h) => h.coach_id)].filter(Boolean);
  let profs = []; let warn = '';
  try { profs = await api.getProfiles(ids); } catch (e) { warn = 'Coach names could not be loaded: ' + errMsg(e); }
  const by = Object.fromEntries(profs.map((p) => [p.id, p]));
  const main = by[c.main_coach_id];
  const notes = reviews.filter((r) => r.status === 'done' && r.kind !== 'self' && r.note).slice(-5).reverse();
  const wa = main?.phone ? waLink(main.phone, `Hi Coach ${firstName(main.full_name)}, `) : '';
  return { html: html`
    <h1 class="b-display">Your <em>coach</em>.</h1>
    ${warn ? html`<p class="err">${warn}</p>` : ''}
    <div class="b-card"><div class="b-row">${avatar(main?.full_name || 'Coach')}<span class="grow"><span class="b-label"><b>${main?.full_name || 'Your coach'}</b></span><span class="b-sub block">Main coach</span></span></div>
      ${helpers.map((h) => html`<div class="b-row">${avatar(by[h.coach_id]?.full_name || 'Coach', 'sm')}<span class="grow"><span class="b-label">${by[h.coach_id]?.full_name || 'Helper coach'}</span><span class="b-sub block">Helper coach</span></span></div>`)}</div>
    ${wa ? html`<a class="b-btn" href="${wa}" target="_blank" rel="noopener">Message on WhatsApp</a>` : html`<p class="b-sub center">${main ? 'Your coach has not added a WhatsApp number yet.' : 'Your coach contact is not available right now.'}</p>`}
    <section class="stack-sm"><p class="b-label"><b>Latest notes from your coach</b></p>
      ${notes.length ? notes.map((r) => html`<div class="b-card pad"><p class="b-sub">${KIND_LABEL[r.kind] || 'Review'} · ${fmtDate(r.review_date)}</p><p class="b-label note-text">${r.note}</p></div>`) : html`<div class="b-card pad"><p class="b-sub">Notes appear here after your reviews.</p></div>`}</section>`, opts: { tab: 'coach' } };
}
