/* log.js - logging a meal or a weight, and the person's own readings. Used by customers and by a coach's own record.
   openLogSheet()                         the + tab: meal or weight
   mealButton(slot, label, cls) -> html   opens the camera or gallery, then the meal sheet
   openMealSheet(slot)                    the meal sheet with the kept draft
   hasMealDraft()  recent                 recent.post: the meal posted on the page that is still open
   guardNumbers(root, entries, prev, accepted, retry) -> boolean   the number warnings under [data-warn]
   weighView  readingsView
   carry {weight}                         a weight typed on a coach's weigh screen, taken into the full check */
import { html, str, icon, num, fmtNum, fmtDate, fmtDateY, today, addDays, parseYmd, dateOfIso, resizeImage, toast, busy, errMsg, coachName } from './util.js?v=3';
import * as api from './api.js?v=3';
import { S, setView, actions, inputs, forms, sheet, back, isCoach, navigate, reroute, setDirty, confirmSheet, ownTab } from './shell.js?v=3';
import { SLOT, runPlate } from './shared.js?v=3';
import { checkNumber, parseNum } from './checks.js?v=3';
import { FIELDS, OMRON, TAPE, KIND_LABEL, previousValues } from './plan.js?v=3';
import { sticker } from './art.js?v=3';

export const offlineNote = () => (navigator.onLine === false ? 'You are offline. ' : '');
window.addEventListener('offline', () => toast('You are offline. Nothing can be sent until you reconnect.', 'error'));
window.addEventListener('online', () => toast('You are back online.'));

export function setFieldError(root, msg) {
  const el = root.querySelector('[data-err]'); if (!el) return toast(msg, 'error');
  el.textContent = msg; el.hidden = !msg;
  if (msg) el.scrollIntoView({ block: 'nearest' });
}

// ---------- The + sheet ----------
export function openLogSheet() {
  return sheet(html`<h2 class="sheet-title">What are you <em>logging</em>?</h2>
    ${hasMealDraft()
      ? html`<button type="button" class="b-card pick-row" data-act="mealResume"><b>Finish your meal</b><span class="b-sub">Your photo is waiting to be posted</span></button>`
      : html`<label class="b-card pick-row file-btn"><b>A meal</b><span class="b-sub">Take a photo or pick one</span><input class="vh" type="file" accept="image/*" data-on="mealPick"></label>`}
    <a class="b-card pick-row" href="#/weigh"><b>My weight</b><span class="b-sub">One number, and more if you want</span></a>
    <button type="button" class="b-btn ghost quiet" data-act="sheetClose">Close</button>`, { label: 'Log something' });
}

// ---------- A meal ----------
const draft = { taken: new Set(), cid: '', blob: null, url: '', slot: '', day: 'today', caption: '', path: '', error: '', sending: false };
export const recent = { post: null, route: '' };
window.addEventListener('hashchange', () => { if (recent.post && location.hash.slice(1).split('?')[0] !== recent.route) recent.post = null; });
let box = null; // the open meal sheet

const guessSlot = () => { const h = new Date().getHours(); return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : h < 18 ? 'snack' : 'dinner'; };
const ORDER = ['breakfast', 'lunch', 'dinner', 'snack'];
const logged = (slot, day) => draft.taken.has(`${day === 'yesterday' ? addDays(today(), -1) : today()}:${slot}`);
function freeSlot() {
  const from = ORDER.indexOf(guessSlot());
  return [...ORDER.slice(from), ...ORDER.slice(0, from)].find((s) => !logged(s, 'today')) || ORDER[from];
}
export const hasMealDraft = () => !!draft.blob && draft.cid === S.client?.id;
function clearDraft() {
  if (draft.url) URL.revokeObjectURL(draft.url);
  Object.assign(draft, { cid: '', blob: null, url: '', slot: '', day: 'today', caption: '', path: '', error: '', sending: false });
  setDirty('meal', false);
}
export const mealButton = (slot, label, cls = '') => html`<label class="b-btn file-btn ${cls}">${icon('camera')}<span>${label}</span><input class="vh" type="file" accept="image/*" data-on="mealPick" data-slot="${slot}" data-key="photo-${slot}"></label>`;

inputs.mealPick = async (el) => {
  const file = el.files?.[0]; el.value = ''; if (!file) return;
  try {
    const blob = await resizeImage(file, { max: 640, quality: 0.6 });
    if (draft.cid !== S.client.id) clearDraft();
    let posts = [];
    try { posts = await api.getPosts(S.client.id); } catch (e) { console.warn(e); }
    draft.taken = new Set(posts.filter((p) => p.kind === 'meal').map((p) => `${dateOfIso(p.created_at)}:${p.slot}`));
    const slot = el.dataset.slot || draft.slot || freeSlot();
    if (draft.url) URL.revokeObjectURL(draft.url);
    Object.assign(draft, { cid: S.client.id, blob, url: URL.createObjectURL(blob), slot, path: '', error: '' });
    setDirty('meal');
    openMealSheet();
  } catch (e) { console.error(e); toast(errMsg(e), 'error'); }
};
actions.mealResume = () => openMealSheet();

function mealForm() {
  const seg = (label, act, options, on) => html`<div class="seg wrap-seg" role="group" aria-label="${label}">${options.map(([k, text]) => html`<button type="button" data-act="${act}" data-v="${k}" aria-pressed="${on === k ? 'true' : 'false'}">${text}</button>`)}</div>`;
  return html`<h2 class="sheet-title">Your <em>meal</em></h2>
    <form class="stack" data-form="meal" novalidate>
      <div class="meal-preview"><img src="${draft.url}" alt="Your meal photo">
        <label class="b-btn ghost small file-btn">Change photo<input class="vh" type="file" accept="image/*" data-on="mealPick"></label></div>
      ${seg('Which meal', 'mealSlot', Object.entries(SLOT), draft.slot)}
      ${seg('Which day', 'mealDay', [['today', 'Today'], ['yesterday', 'Yesterday']], draft.day)}
      ${logged(draft.slot, draft.day) ? html`<p class="b-sub" role="status">${SLOT[draft.slot]} is already logged ${draft.day}. This adds a second one.</p>` : ''}
      <label class="field"><span>Caption (optional)</span><input name="caption" value="${draft.caption}" data-on="mealCaption" maxlength="200" autocomplete="off" enterkeyhint="send"></label>
      <div class="err" data-err role="alert" ${draft.error ? '' : 'hidden'}>${draft.error}</div>
      <button class="b-btn" type="submit">Post meal</button>
      <button type="button" class="b-btn ghost quiet" data-act="mealDiscard">Discard this photo</button>
    </form>`;
}
function paintMeal(focus) {
  if (!box) return;
  box.el.innerHTML = str(mealForm());
  if (focus) box.el.querySelector(focus)?.focus();
}
export function openMealSheet(slot) {
  if (!hasMealDraft()) return;
  if (slot) draft.slot = slot;
  if (box) return paintMeal('[type=submit]');
  draft.error = '';
  box = sheet(mealForm(), { label: 'Your meal', onClose: () => {
    box = null;
    if (!hasMealDraft()) return;
    toast('Your photo is kept. Tap + or the photo button to finish.');
    if (/^\/(today|meals|me|me\/meals)$/.test(S.route)) { S.keepScroll = true; reroute(); }
  } });
}
actions.mealSlot = (el) => { draft.slot = el.dataset.v; draft.error = ''; paintMeal(`[data-act="mealSlot"][data-v="${draft.slot}"]`); };
actions.mealDay = (el) => { draft.day = el.dataset.v; draft.error = ''; paintMeal(`[data-act="mealDay"][data-v="${draft.day}"]`); };
inputs.mealCaption = (el) => { draft.caption = el.value; };
actions.mealDiscard = () => { clearDraft(); box?.close(); reroute(); };

const SLOT_HOUR = { breakfast: [8, 0], lunch: [12, 30], snack: [16, 0], dinner: [19, 0] };
forms.meal = async (form) => {
  if (draft.sending) return;
  const fail = (m) => { draft.error = m; setFieldError(form.isConnected ? form : document, m); };
  if (offlineNote()) return fail('You are offline. Your photo and caption are still here. Connect and tap Post meal again.');
  fail('');
  draft.sending = true;
  await busy(form.querySelector('[type=submit]'), async () => {
    const cid = draft.cid;
    if (!draft.path) draft.path = await api.uploadBlob(cid, draft.blob);
    const row = { client_id: cid, author_id: S.me.id, kind: 'meal', slot: draft.slot, photo_path: draft.path, caption: draft.caption.trim() || null };
    if (draft.day === 'yesterday') { const d = parseYmd(addDays(today(), -1)); d.setHours(...SLOT_HOUR[draft.slot]); row.created_at = d.toISOString(); }
    const post = await api.insertPost(row);
    try { await api.insertPhoto({ client_id: cid, post_id: post.id, kind: 'meal', path: draft.path, created_by: S.me.id }); } catch (e) { console.warn(e); }
    api.notifyBg({ type: 'post', client_id: cid, target_id: post.id });
    runPlate(post.id); // background AI plate check; the card updates when it finishes
    const yesterday = draft.day === 'yesterday';
    Object.assign(recent, { post: yesterday ? null : post, route: S.route });
    clearDraft();
    box?.close();
    toast(yesterday ? "Meal added to yesterday" : 'Meal posted');
    S.keepScroll = true; reroute();
  }, (m) => fail(`Your meal was not posted: ${m.replace(/\s*Your photo is still here, try again\./, '')} Your photo and caption are still here.`));
  draft.sending = false;
};

// ---------- Number warnings ----------
const fieldName = (f) => OMRON.find((o) => o.f === f)?.label || TAPE.find((t) => t.f === f)?.label || f;
// entries: [{f, value}] as typed. false = a warning is showing and nothing may be saved yet.
export function guardNumbers(root, entries, prev, accepted, retry) {
  const slot = root.querySelector('[data-warn]');
  slot.innerHTML = '';
  for (const { f, value } of entries) {
    const r = checkNumber(f, value, prev[f]);
    if (r.ok || (!r.hard && accepted[f] === r.value)) continue;
    const msg = f === 'weight' ? r.msg : `${fieldName(f)}: ${r.msg}`;
    slot.innerHTML = str(html`<div class="warn-card num-warn" role="alert"><span class="grow">${msg}</span>
      ${r.fix !== null ? html`<button type="button" class="pill" data-fix>Use ${r.fix.toFixed(1)}</button>` : ''}
      ${!r.hard ? html`<button type="button" class="pill" data-ok>Yes, it is right</button>` : ''}</div>`);
    const input = root.querySelector(`input[data-f="${f}"]`);
    slot.querySelector('[data-fix]')?.addEventListener('click', () => {
      input.value = r.fix.toFixed(1); input.dispatchEvent(new Event('input', { bubbles: true })); slot.innerHTML = ''; root.querySelector('[type=submit]')?.focus();
    });
    slot.querySelector('[data-ok]')?.addEventListener('click', () => { accepted[f] = r.value; slot.innerHTML = ''; retry(); });
    slot.firstElementChild.scrollIntoView({ block: 'nearest' });
    if (r.hard && r.fix === null) input?.focus();
    return false;
  }
  return true;
}

// ---------- This week's weight ----------
const EXTRA = [['body_fat', 'Body fat, %'], ['visceral', 'Visceral fat'], ['muscle', 'Muscle, %'], ['navel', 'Waist at navel, cm']];
const W_FIELDS = ['weight', ...EXTRA.map((e) => e[0])];
let w = null; // {cid, entry, prev, lastDate, reviews, vals, accepted, more, saved, coach}

export const todaysSelf = (reviews) => reviews.filter((r) => r.kind === 'self' && r.status === 'done' && r.review_date === today() && r.created_by === S.me.id).pop() || null;

export const carry = { weight: '' };
export async function weighView() {
  const c = S.client;
  const reviews = await api.getReviews(c.id);
  const entry = todaysSelf(reviews);
  const earlier = reviews.filter((r) => r.status === 'done' && r.id !== entry?.id && num(r.weight) !== null);
  const keep = w && w.cid === c.id && S.dirty.has('weigh');
  let coach = '';
  if (!c.is_self) { try { coach = coachName((await api.getProfiles([c.main_coach_id]))[0]?.full_name); } catch (e) { coach = 'Your coach'; } }
  w = {
    cid: c.id, entry, reviews, coach, saved: null,
    prev: previousValues(reviews, entry?.id), lastDate: earlier[earlier.length - 1]?.review_date || null,
    vals: keep ? w.vals : Object.fromEntries(W_FIELDS.map((f) => [f, num(entry?.[f]) === null ? '' : String(num(entry[f]))])),
    accepted: keep ? w.accepted : {}, more: keep ? w.more : EXTRA.some(([f]) => num(entry?.[f]) !== null),
  };
  return { html: weighForm(), opts: { tab: ownTab('today'), flow: true }, after: () => { bare(); const i = document.querySelector('.weigh-in'); if (i && !i.value) i.focus({ preventScroll: true }); } };
}
// the flow screens have no header, as in the design
const bare = () => { const top = document.querySelector('.b-top'); if (top) top.style.display = 'none'; };
const homeLink = () => (isCoach() ? '#/me' : '#/today');
function weighForm() {
  const lastW = w.prev.weight;
  return html`${back(homeLink(), isCoach() ? 'Me' : 'Today')}
    <h1 class="b-display flow-title">This week's <em>weight</em></h1>
    <p class="b-lede pull">Before breakfast, after the toilet, same scale.</p>
    <form class="stack" data-form="weigh" novalidate>
      <label class="b-card weigh-card"><span class="b-sub">Weight, kg</span>
        <input class="weigh-in" name="weight" data-on="weighVal" data-f="weight" value="${w.vals.weight}" inputmode="decimal" autocomplete="off" aria-label="Weight in kg" maxlength="6" enterkeyhint="done">
        <span class="b-sub">${lastW != null ? `Last time ${fmtNum(lastW)} kg${w.lastDate ? ', on ' + fmtDate(w.lastDate) : ''}` : 'Your first weigh-in'}</span></label>
      <div data-warn></div>
      <div class="err" data-err role="alert" hidden></div>
      <button class="b-btn" type="submit">Save</button>
      ${S.client.is_self ? html`<button type="button" class="text-btn accent" data-act="weighFull">Add Omron, tape and photos</button>` : html`<button type="button" class="text-btn accent" data-act="weighMore" aria-expanded="${w.more ? 'true' : 'false'}">${w.more ? 'Hide the extra numbers' : 'Add body fat, waist and more'}</button>
      <div class="stack" data-extra ${w.more ? '' : 'hidden'}>
        <div class="b-card">${EXTRA.map(([f, label]) => html`<label class="b-row num-row"><span class="grow"><b class="row-t">${label}</b><span class="b-sub block">${w.prev[f] != null ? 'Last ' + fmtNum(w.prev[f]) : 'Not measured yet'}</span></span><input class="numin" data-on="weighVal" data-f="${f}" value="${w.vals[f]}" inputmode="decimal" autocomplete="off" aria-label="${label}" maxlength="6"></label>`)}</div>
        <a class="text-btn" href="#/self-check">All tape and Omron numbers, step by step</a>
      </div>`}
    </form>`;
}
inputs.weighVal = (el) => {
  w.vals[el.dataset.f] = el.value; delete w.accepted[el.dataset.f]; setDirty('weigh');
  const form = el.closest('form'); form.querySelector('[data-warn]').innerHTML = ''; setFieldError(form, '');
};
actions.weighMore = (el) => {
  w.more = !w.more;
  el.setAttribute('aria-expanded', String(w.more)); el.textContent = w.more ? 'Hide the extra numbers' : 'Add body fat, waist and more';
  el.closest('form').querySelector('[data-extra]').hidden = !w.more;
};
actions.weighFull = () => {
  if (w.vals.weight.trim() && parseNum(w.vals.weight) !== num(w.entry?.weight)) carry.weight = w.vals.weight.trim();
  setDirty('weigh', false);
  navigate('#/me/check');
};
forms.weigh = async (form) => {
  setFieldError(form, '');
  // a coach's own screen has the weight only, so it never writes the other numbers of today's reading
  const fields = S.client.is_self ? ['weight'] : W_FIELDS;
  const typed = fields.map((f) => ({ f, value: w.vals[f] }));
  if (typed.every((t) => parseNum(t.value) === null)) return setFieldError(form, 'Type your weight first, such as 70.4.');
  if (!guardNumbers(form, typed, w.prev, w.accepted, () => form.requestSubmit())) {
    if (form.querySelector('[data-warn]').textContent && typed.some((t) => t.f !== 'weight' && !checkNumber(t.f, t.value, w.prev[t.f]).ok)) { w.more = true; form.querySelector('[data-extra]').hidden = false; }
    return;
  }
  if (offlineNote()) return setFieldError(form, 'You are offline. Your number is still here. Connect and tap Save again.');
  await busy(form.querySelector('[type=submit]'), async () => {
    const row = { client_id: w.cid, kind: 'self', status: 'done', review_date: today(), created_by: S.me.id };
    fields.forEach((f) => { const v = parseNum(w.vals[f]); if (v !== null || w.entry) row[f] = v; });
    const entry = await api.saveReview(w.entry?.id || null, row);
    w.entry = entry; setDirty('weigh', false);
    w.saved = num(entry.weight);
    const v = savedPage();
    setView(v, { tab: ownTab('today'), flow: true }); bare();
    document.querySelector('.saved-screen h1')?.focus();
  }, (m) => setFieldError(form, `Your weight was not saved: ${m} Your numbers are still here.`));
};
function savedPage() {
  const c = S.client;
  const now = w.saved, last = w.prev.weight ?? null;
  const firstR = w.reviews.find((r) => r.status === 'done' && r.id !== w.entry.id && num(r.weight) !== null);
  const diff = (from) => Math.round((now - from) * 10) / 10;
  const said = (d, same) => (d === 0 ? same : `${Math.abs(d).toFixed(1)} kg ${d < 0 ? 'down' : 'up'}`);
  const d = now !== null && last !== null ? diff(last) : null;
  const [a, b] = now === null ? ['Saved,', 'thank you'] : d === null ? ['Saved.', 'This is your starting point.']
    : d === 0 ? ['Same as', 'last time'] : [`${Math.abs(d).toFixed(1)} kg`, d < 0 ? 'down' : 'up'];
  const day1 = firstR && firstR.review_date <= c.start_date ? 'day 1' : firstR ? fmtDate(firstR.review_date) : '';
  const trend = d === null ? '' : [w.lastDate ? `Since ${fmtDate(w.lastDate)}.` : '', firstR ? `${said(diff(num(firstR.weight)), 'Same as')}${diff(num(firstR.weight)) === 0 ? '' : ' since'} ${day1}.` : '',
    d > 0 ? 'Water and sleep move the scale too. ' + (c.is_self ? 'Look at the trend, not one day.' : 'Your coach will look at the trend.') : ''].filter(Boolean).join(' ');
  const seen = c.is_self ? (c.share_with_leader ? 'You and your team leader can see it.' : 'Only you can see it.') : `${w.coach} can see it now.`;
  return html`<div class="saved-screen" role="status">
    ${sticker('proud', 132, -4)}
    <h1 class="saved-h" tabindex="-1">${a} <em>${b}</em></h1>
    <p class="b-lede">${trend} ${seen}</p>
    <div class="stack-sm w-full"><a class="b-btn" href="${isCoach() ? '#/me/numbers' : '#/progress'}">${isCoach() ? 'See my numbers' : 'See my progress'}</a>
    <button type="button" class="b-btn ghost" data-act="weighEdit">Fix the number</button>
    <a class="text-btn" href="${homeLink()}">Done</a></div></div>`;
}
actions.weighEdit = () => {
  setView(weighForm(), { tab: ownTab('today'), flow: true }); bare();
  const i = document.querySelector('.weigh-in'); i.focus(); i.select();
};

// ---------- My readings ----------
let rd = null; // {reviews}
const ALL = ['weight', 'body_fat', 'muscle', 'visceral', 'body_age', 'bmi', 'bmr', 'antioxidant', ...TAPE.map((t) => t.f)];
const UNIT = { weight: 'kg', body_fat: '%', muscle: '%', bmr: 'kcal', ...Object.fromEntries(TAPE.map((t) => [t.f, 'cm'])) };
const SHORT = { weight: 'Weight', body_fat: 'Body fat', muscle: 'Muscle', visceral: 'Visceral fat', body_age: 'Body age', bmi: 'BMI', bmr: 'BMR', antioxidant: 'Antioxidant', waist_p5: 'Above navel', navel: 'Waist', hips_m5: 'Below navel 5', hips_m10: 'Below navel 10', thigh: 'Thigh', calf: 'Calf', arm: 'Arm' };
const summary = (r) => ALL.filter((f) => num(r[f]) !== null).map((f) => `${SHORT[f]} ${fmtNum(r[f])}${UNIT[f] ? (UNIT[f] === '%' ? '%' : ' ' + UNIT[f]) : ''}`).join(', ');
const mine = (r) => r.kind === 'self' && r.created_by === S.me.id;

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
// a coach's own record: "4 photos" (body), then Omron screen photos
function photoText(id) {
  const list = rd.photos.filter((p) => p.review_id === id);
  const screens = list.filter((p) => p.kind.startsWith('omron_')).length;
  return [list.length - screens ? plural(list.length - screens, 'photo') : '', screens ? plural(screens, 'Omron photo') : ''].filter(Boolean).join(', ');
}
export async function readingsView() {
  const own = !!S.client.is_self;
  const reviews = await api.getReviews(S.client.id);
  let photos = []; let photoError = '';
  if (own) { try { photos = await api.getPhotos(S.client.id); } catch (e) { console.warn(e); photoError = errMsg(e); } }
  rd = { reviews, photos };
  // your own readings are listed even when they hold only photos, so they can be changed or deleted
  const list = reviews.filter((r) => r.status === 'done' && (FIELDS.some((f) => num(r[f]) !== null) || (own && (mine(r) || photos.some((p) => p.review_id === r.id))))).reverse();
  return { html: html`
    ${back(isCoach() ? '#/me/numbers' : '#/progress', isCoach() ? 'My numbers' : 'Progress')}
    <h1 class="b-display flow-title">My <em>readings</em></h1>
    ${photoError ? html`<div class="err" role="alert">Your photos could not be loaded, so readings with only photos may be missing: ${photoError}</div>` : ''}
    ${list.length ? html`<ul class="stack-sm">${list.map((r) => html`<li class="b-card pad reading">
      <p class="b-label"><b>${fmtDateY(r.review_date)}</b></p>
      <p class="b-sub">${r.kind === 'self' ? (own ? 'Your own check' : 'Weighed at home') : `${KIND_LABEL[r.kind] || 'Review'} with a coach, read only`}</p>
      ${summary(r) ? html`<p class="b-label">${summary(r)}</p>` : ''}
      ${own ? (photoText(r.id) ? html`<p class="b-label">${photoText(r.id)}</p>` : summary(r) || photoError ? '' : html`<p class="b-sub">Nothing recorded.</p>`) : ''}
      ${mine(r) ? html`<div class="two">${own ? html`<a class="b-btn ghost small" href="#/me/check/${r.id}" aria-label="Edit the reading of ${fmtDate(r.review_date)}">Edit</a>`
        : html`<button type="button" class="b-btn ghost small" data-act="rdEdit" data-id="${r.id}" aria-label="Edit the reading of ${fmtDate(r.review_date)}">Edit</button>`}
        <button type="button" class="b-btn ghost small danger-text" data-act="rdDelete" data-id="${r.id}" aria-label="Delete the reading of ${fmtDate(r.review_date)}">Delete</button></div>` : ''}</li>`)}</ul>`
      : html`<div class="b-card pad stack-sm empty"><p class="b-label"><b>No readings yet.</b></p><p class="b-sub">Weigh in once and your line starts.</p><a class="b-btn" href="#/weigh">Weigh in</a></div>`}`, opts: { tab: ownTab('progress') } };
}
let ed = null; // {r, vals, accepted, prev, sheet}
actions.rdEdit = (el) => {
  const r = rd.reviews.find((x) => x.id === el.dataset.id);
  const fields = ALL.filter((f) => ['weight', 'body_fat', 'muscle', 'visceral', 'navel'].includes(f) || num(r[f]) !== null);
  ed = { r, fields, accepted: {}, prev: previousValues(rd.reviews.filter((x) => x.review_date <= r.review_date), r.id), vals: Object.fromEntries(fields.map((f) => [f, num(r[f]) === null ? '' : String(num(r[f]))])) };
  ed.sheet = sheet(html`<h2 class="sheet-title">${fmtDate(r.review_date)}</h2>
    <form class="stack" data-form="reading" novalidate>
      <div class="b-card">${fields.map((f) => html`<label class="b-row num-row"><span class="grow"><b class="row-t">${SHORT[f]}${UNIT[f] ? ', ' + UNIT[f] : ''}</b></span><input class="numin" data-on="rdVal" data-f="${f}" value="${ed.vals[f]}" inputmode="decimal" autocomplete="off" aria-label="${SHORT[f]}"></label>`)}</div>
      <div data-warn></div><div class="err" data-err role="alert" hidden></div>
      <button class="b-btn" type="submit">Save changes</button>
      <button type="button" class="b-btn ghost quiet" data-act="sheetClose">Cancel</button>
    </form>`, { label: 'Edit reading', onClose: () => setDirty('reading', false) });
};
inputs.rdVal = (el) => { ed.vals[el.dataset.f] = el.value; delete ed.accepted[el.dataset.f]; setDirty('reading'); el.closest('form').querySelector('[data-warn]').innerHTML = ''; };
forms.reading = async (form) => {
  setFieldError(form, '');
  const typed = ed.fields.map((f) => ({ f, value: ed.vals[f] }));
  if (typed.every((t) => parseNum(t.value) === null)) return setFieldError(form, 'Keep at least one number, or delete this reading instead.');
  if (!guardNumbers(form, typed, ed.prev, ed.accepted, () => form.requestSubmit())) return;
  if (offlineNote()) return setFieldError(form, 'You are offline. Your changes are still here. Connect and tap Save again.');
  await busy(form.querySelector('[type=submit]'), async () => {
    await api.saveReview(ed.r.id, Object.fromEntries(typed.map((t) => [t.f, parseNum(t.value)])));
    ed.sheet.close(); toast('Reading saved'); S.keepScroll = true; reroute();
  }, (m) => setFieldError(form, `Not saved: ${m} Your changes are still here.`));
};
actions.rdDelete = async (el) => {
  const r = rd.reviews.find((x) => x.id === el.dataset.id);
  const pics = rd.photos.some((p) => p.review_id === r.id) ? `Also deleted: ${photoText(r.id)}.` : '';
  const text = [summary(r) && pics ? summary(r) + '.' : summary(r), pics].filter(Boolean).join(' ');
  if (!await confirmSheet({ title: `Delete the reading of ${fmtDate(r.review_date)}?`, text, yes: 'Delete', no: 'Keep it', danger: true })) return;
  try {
    const { warning } = await api.deleteReview(r.id);
    toast(warning || 'Reading deleted', warning ? 'error' : 'ok'); S.keepScroll = true; reroute();
  } catch (e) { console.error(e); toast('The reading was not deleted: ' + errMsg(e), 'error'); }
};
