/* me.js - the coach's own day, numbers, meals and start screen. It shares log.js and the customer pieces in client.js. */
import { html, icon, raw, num, fmtNum, fmtDelta, fmtDate, fmtDateY, fmtTime, today, dayNumber, daysBetween, errMsg, toast, busy } from './util.js?v=6';
import * as api from './api.js?v=6';
import { S, actions, inputs, forms, navigate, reroute, back, confirmSheet } from './shell.js?v=6';
import { planMode, isLifestyle, hasShake, lifeOn, LIFE, doneReviews, series, OMRON, TAPE } from './plan.js?v=6';
import { photoImg, SLOT } from './shared.js?v=6';
import { sticker, trail } from './art.js?v=6';
import { loadDay, day, setDayPaint, moments, productRows, takeButton, coachWord, mealGrid, chev } from './client.js?v=6';
import { mealButton, hasMealDraft, recent, offlineNote, setFieldError } from './log.js?v=6';
import { enablePush, pushState, quickPushState } from './push.js?v=6';

const isLeader = () => S.team?.leader_id === S.me.id;
const shared = () => !!S.client?.share_with_leader && !isLeader();
function head(tab) {
  const seg = [['day', 'Today', '#/me'], ['body', 'My numbers', '#/me/numbers'], ['food', 'My meals', '#/me/meals']];
  return html`<div class="me-head"><h1 class="b-display">Your own <em>day</em>.</h1>
    <p class="b-sub lock-line">${icon('lock')}<span>${shared() ? 'You and your team leader can see this' : 'Only you can see this'}</span></p></div>
    <nav class="seg" aria-label="My pages">${seg.map(([k, label, href]) => html`<a href="${href}" ${tab === k ? raw('aria-current="page"') : ''}>${label}</a>`)}</nav>`;
}

// ---------- Today ----------
let me = null; // {reviews, word, pushOn}
export async function meView() {
  if (!S.client) return meStartView();
  const c = S.client;
  // no answer yet (saved screen): assume reminders reach them until the refresh knows better
  const reminders = quickPushState().then((st) => st || { on: true }, () => ({ on: false }));
  const [, reviews, word, push] = await Promise.all([loadDay(c), api.getReviews(c.id), coachWord(c), reminders, S.teamReady]);
  me = { reviews, word, pushOn: push.on };
  setDayPaint(mePage);
  return mePage();
}
const slotNow = () => { const h = new Date().getHours(); return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : 'dinner'; };
function mealCard() {
  const slot = recent.post?.slot || slotNow();
  const post = day.posts.filter((p) => p.slot === slot).pop();
  const other = day.posts.filter((p) => p.slot !== slot).pop();
  const p = post?.plate;
  return html`<section class="b-card now moment" aria-label="${SLOT[slot]}"><div class="moment-head"><h2>${SLOT[slot]}</h2>${other ? html`<span class="b-sub">${SLOT[other.slot].toLowerCase()} logged, ${fmtTime(other.created_at)}</span>` : ''}</div>
    ${post ? html`<div class="sent-row">${photoImg('', SLOT[slot] + ' photo', 'sent-img', post.photo_path)}
        <a class="grow" href="#/post/${post.id}"><span class="row-t block">Logged, ${fmtTime(post.created_at)}</span><span class="b-sub block">${p ? `App's guess: ${p.protein}% protein, ${p.veg}% greens, ${p.carbs}% carbs` : 'Tap to see it'}</span></a>
        ${recent.post?.id === post.id ? html`<button type="button" class="inline-link danger" data-act="undoMeal" data-key="undo-meal">Undo</button>` : ''}</div>`
      : hasMealDraft() ? html`<button type="button" class="b-btn" data-act="mealResume">${icon('camera')}<span>Finish your meal</span></button>` : mealButton(slot, `Photograph ${slot}`)}</section>`;
}
// one row per time of day, each taken on its own
function productCard(c) {
  const list = moments(c).filter((m) => m.items.length);
  if (!list.length) return '';
  return html`<section class="b-card moment products" aria-label="My products"><div class="moment-head"><h2>My products</h2></div>${list.map(({ id, title, items }) => {
    const row = 'me-' + id; const open = day.open.has(row);
    const taken = items.filter((i) => day.done.has(i.key)).length;
    const text = taken === items.length ? (taken === 1 ? 'Taken' : `All ${taken} taken`) : taken ? `${taken} of ${items.length} taken` : items.map((i) => i.name).join(', ');
    return html`<div class="prod-row"><div class="moment-row"><div class="grow"><span class="row-t block">${title}</span><span class="b-sub block">${text}</span>
      <button type="button" class="inline-link" data-act="openItems" data-m="${row}" data-key="open-${row}" aria-label="${open ? 'Hide' : 'One by one'}, ${title}" aria-expanded="${open ? 'true' : 'false'}">${open ? 'Hide' : 'One by one'}</button></div>
      ${takeButton(row, items, '', items.length === 1 ? 'I took it' : 'I took them')}</div>${open ? productRows(items) : ''}</div>`;
  })}</section>`;
}
const swRow = (act, on, title, sub) => html`<button type="button" class="b-row switch-row" data-act="${act}" data-key="${act}" role="switch" aria-checked="${on ? 'true' : 'false'}"><span class="grow"><span class="row-t block">${title}</span><span class="b-sub block">${sub}</span></span><span class="sw ${on ? 'on' : ''}" aria-hidden="true"><i></i></span></button>`;
function mePage() {
  const c = S.client;
  const last = doneReviews(me.reviews).filter((r) => num(r.weight) !== null).pop();
  const ago = last ? daysBetween(last.review_date, today()) : null;
  const weight = ago === null ? 'One number, ten seconds.' : `Last was ${fmtNum(last.weight)} kg, ${ago === 0 ? 'today' : ago === 1 ? 'yesterday' : ago + ' days ago'}`;
  const program = planMode(c) === 'program' && !isLifestyle(c);
  const remind = !!(c.plan || {}).remind;
  return { html: html`${head('day')}
    ${program ? html`<div class="today-head"><p class="row-t">Day ${dayNumber(c)} of 90</p>${trail(c, me.reviews)}</div>` : ''}
    ${me.word}
    ${mealCard()}
    ${productCard(c)}
    <a class="b-card b-row weight-row" href="#/weigh"><span class="grow"><span class="row-t block">This week's weight</span><span class="b-sub block">${weight}</span></span>${chev}</a>
    <div class="b-card">
      ${isLeader() ? '' : swRow('meShare', c.share_with_leader, 'Share with my team leader', 'Meals and numbers only. Body photos always stay private.')}
      ${swRow('meRemind', remind, 'Remind me about meals', remind && !me.pushOn ? 'Also turn on notifications in your profile, or nothing can reach you.' : `A short nudge at breakfast${hasShake(c) ? ', lunch and for your TrimShake' : ' and lunch'}.`)}
      <a class="b-row" href="#/me/start"><span class="grow"><span class="row-t block">My plan and my data</span><span class="b-sub block">Change what you follow, or delete it all</span></span>${chev}</a></div>`, opts: { tab: 'me' } };
}
async function saveSwitch(el, save, message) {
  const on = el.getAttribute('aria-checked') !== 'true';
  await busy(el, async () => {
    if (offlineNote()) throw new Error('You are offline. Connect and tap again.');
    S.client = await save(on);
    toast(message(on));
    S.keepScroll = true; reroute();
  }, (m) => toast('That was not changed: ' + m, 'error'));
}
actions.meShare = (el) => saveSwitch(el, (on) => api.setShare(S.client.id, on), (on) => (on ? 'Your team leader can now see your meals and numbers' : 'Sharing is off. Only you can see it now.'));
actions.meRemind = (el) => saveSwitch(el, async (on) => {
  const row = await api.mergePlan(S.client.id, { remind: on });
  if (on && !(await pushState()).on) {
    try { await enablePush(); } catch (e) { toast('Reminders are saved, but notifications could not be turned on: ' + errMsg(e), 'error'); }
  }
  return row;
}, (on) => (on ? 'Meal reminders are on' : 'Meal reminders are off'));

// ---------- My numbers ----------
// [field, label, is going down good (null: neither way)]
const unit = (s) => (s.unit ? `${s.label}, ${s.unit}` : s.label);
// each percent is followed by the same thing in kg
const KG_ROW = { body_fat: ['fat_kg', 'Body fat, kg', true], muscle: ['muscle_kg', 'Skeletal muscle, kg', false] };
const GROUPS = [
  ['Omron', [...OMRON.flatMap((o) => [[o.f, unit(o), o.f === 'muscle' ? false : o.f === 'bmr' ? null : true], ...(KG_ROW[o.f] ? [KG_ROW[o.f]] : [])]), ['antioxidant', 'Antioxidant score', false]]],
  ['Tape', TAPE.map((t) => [t.f, unit(t), true])],
];
const BODY = ['front', 'back', 'left', 'right'];
// drawn 1:1 in CSS px: values along the top, dates along the bottom, the line between them
function spark(s) {
  const pts = s.length > 8 ? [s[0], ...s.slice(-7)] : s; // always the true first, which the change counts from
  const a = pts[0], b = pts[pts.length - 1], one = pts.length === 1;
  const vs = pts.map((p) => p.v); const lo = Math.min(...vs), r = Math.max(...vs) - lo;
  const xy = pts.map((p, i) => [one ? 66 : 5 + i * (122 / (pts.length - 1)), r ? 42 - ((p.v - lo) / r) * 22 : 31]);
  const start = xy[0], end = xy[xy.length - 1];
  const when = (p) => (p.date === today() ? 'Today' : fmtDate(p.date));
  const said = (p) => `${fmtNum(p.v)} ${p.date === today() ? 'today' : 'on ' + fmtDate(p.date)}`;
  const text = (x, y, anchor, t, cls) => `<text x="${x}" y="${y}" text-anchor="${anchor}" class="${cls}">${t}</text>`;
  const labels = one ? text(66, 12, 'middle', fmtNum(a.v), 'v') + text(66, 59, 'middle', when(a), 'd')
    : text(0, 12, 'start', fmtNum(a.v), 'v') + text(132, 12, 'end', fmtNum(b.v), 'v')
      + (a.date === b.date ? text(66, 59, 'middle', when(a), 'd') : text(0, 59, 'start', when(a), 'd') + text(132, 59, 'end', when(b), 'd'));
  return raw(`<svg class="spark" viewBox="0 0 132 62" role="img" aria-label="${one ? said(a) : `From ${said(a)} to ${said(b)}`}"><path d="${xy.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')}" fill="none" stroke="#172554" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${one ? '' : `<circle cx="${start[0]}" cy="${start[1].toFixed(1)}" r="2.6" fill="#172554"/>`}<circle cx="${end[0].toFixed(1)}" cy="${end[1].toFixed(1)}" r="3.6" fill="#EA580C"/>${labels}</svg>`);
}
function sparkRow([, label, down], s) {
  const d = s.length > 1 ? Math.round((s[s.length - 1].v - s[0].v) * 10) / 10 : null;
  const good = d === null || d === 0 || (down !== null && (down ? d < 0 : d > 0));
  return html`<li class="b-row spark-row"><span class="grow"><span class="b-sub block">${label}</span><span class="spark-v">${fmtNum(s[s.length - 1].v)}</span></span>${spark(s)}<span class="spark-d ${good ? '' : 'flat'}">${d === null ? '' : fmtDelta(d)}</span></li>`;
}
// the newest reading that has body photos; they stay private even when numbers are shared
async function photoBlock(reviews, loading) {
  try {
    const photos = (await loading).filter((p) => BODY.includes(p.kind));
    const last = doneReviews(reviews).filter((r) => photos.some((p) => p.review_id === r.id))
      .sort((a, b) => (a.review_date + a.created_at).localeCompare(b.review_date + b.created_at)).pop();
    if (!last) return '';
    const byKind = Object.fromEntries(photos.filter((p) => p.review_id === last.id).map((p) => [p.kind, p.path]));
    return html`<h2 class="lab">Photos, ${fmtDateY(last.review_date)}</h2>
      <div class="b-card pad stack-sm"><div class="mt-grid">${BODY.filter((k) => byKind[k]).map((k) => html`<span class="mt">${photoImg('', k + ' photo', 'me-shot', byKind[k])}<span>${k[0].toUpperCase() + k.slice(1)}</span></span>`)}</div>
      ${shared() ? html`<p class="b-sub">Your photos are private. Only you can see them.</p>` : ''}
      <a class="b-btn ghost small" href="#/me/compare">Compare photos</a></div>`;
  } catch (e) {
    console.warn(e);
    return html`<h2 class="lab">Photos</h2><div class="err" role="alert">Your photos could not be loaded: ${errMsg(e)}</div>`;
  }
}
export async function meNumbersView() {
  if (!S.client) return meStartView();
  const c = S.client;
  const photoRows = api.getPhotos(c.id);
  photoRows.catch(() => {}); // photoBlock shows the reason
  const [reviews] = await Promise.all([api.getReviews(c.id), S.teamReady]);
  const groups = GROUPS.map(([title, rows]) => [title, rows.map((row) => ({ row, s: series(reviews, row[0]) })).filter((x) => x.s.length)]).filter((g) => g[1].length);
  const photos = await photoBlock(reviews, photoRows);
  const any = reviews.some((r) => r.status === 'done' && r.created_by === S.me.id) || groups.length;
  return { html: html`${head('body')}
    <div class="stack-sm"><a class="b-btn" href="#/me/check">Full check: Omron, tape, photos</a><a class="b-btn ghost" href="#/weigh">Just my weight</a></div>
    ${groups.map(([title, rows]) => html`<h2 class="lab">${title}</h2><ul class="b-card">${rows.map((x) => sparkRow(x.row, x.s))}</ul>`)}
    ${groups.length ? '' : html`<div class="b-card pad empty"><p class="row-t">No numbers yet.</p><p class="b-sub">Add your weight or a full check and your trend starts here.</p></div>`}
    ${photos}
    ${any ? html`<a class="text-btn" href="#/readings">See, fix or delete readings</a>` : ''}`, opts: { tab: 'me' } };
}

// ---------- My meals ----------
export async function meMealsView() {
  if (!S.client) return meStartView();
  const id = S.client.id;
  const [posts, reactions, comments] = await Promise.all([api.getPosts(id), api.getReactions(id), api.getComments(id), S.teamReady]);
  return { html: html`${head('food')}
    ${hasMealDraft() ? html`<button type="button" class="b-btn" data-act="mealResume">Finish your meal post</button>` : mealButton('', 'Add a meal', posts.length ? 'ghost' : '')}
    ${posts.length ? mealGrid(posts, reactions, comments, { byDay: false }) : html`<div class="b-card pad empty"><p class="row-t">No meals yet.</p><p class="b-sub">Photograph your next plate.</p></div>`}`, opts: { tab: 'me' } };
}

// ---------- Start, change, delete ----------
const MODES = [
  ['program', "I'm on the 90 days", 'Day counter, products and reviews', 'proud'],
  ['lifestyle', "I'm on the lifestyle plan", 'My daily products, no day counter', 'water'],
  ['free', 'Just food and weight', 'No products, no plan', 'clean_plate'],
];
let pick = 'lifestyle';
export function meStartView() {
  const c = S.client;
  // past day 90 a program record already sees the lifestyle products, so show those
  if (c) pick = planMode(c) === 'program' && isLifestyle(c) ? 'lifestyle' : planMode(c);
  const plan = c?.plan || {};
  const sw = (k, title, sub, on = plan[k]) => html`<label class="b-row switch-row"><span class="grow"><span class="row-t block">${title}</span><span class="b-sub block">${sub}</span></span><input type="checkbox" role="switch" class="swbox" name="${k}" ${on ? 'checked' : ''}></label>`;
  const products = (mode, rows) => html`<div class="stack" data-products="${mode}" ${pick === mode ? '' : raw('hidden')}><h2 class="lab">My products</h2><div class="b-card">${rows}</div></div>`;
  return { html: html`
    ${c ? back('#/me', 'Me') : ''}
    <h1 class="b-display flow-title">${c ? html`Your <em>plan</em>.` : html`Do it with <em>your clients</em>.`}</h1>
    ${c ? '' : html`<p class="b-lede pull">Log your own food and numbers here. It is the same app they use, so you always know how it feels.</p>`}
    <form class="stack" data-form="mestart" novalidate>
      <fieldset class="picks"><legend class="vh">What are you doing now?</legend>${MODES.map(([k, title, sub, stk]) => html`<label class="pick"><input type="radio" name="mode" value="${k}" data-on="mePlanPick" ${pick === k ? 'checked' : ''}>${sticker(stk, 56)}<span class="grow"><span class="row-t block">${title}</span><span class="b-sub block">${sub}</span></span></label>`)}</fieldset>
      ${c ? html`${products('program', [sw('duo', 'Ultimate Duo', 'R2 Day, R2 Night, Y-Span'), sw('reset', 'RESET', '2 softgels a day'), sw('omega', 'Marine Omega', 'With breakfast')])}
        ${products('lifestyle', LIFE.map(([k, title, sub]) => sw(k, title, k === 'life_omega' ? 'With breakfast' : sub, lifeOn(c, k))))}`
      : html`<div class="b-card pad lock-card">${icon('lock')}<span class="grow"><span class="row-t block">Only you can see it</span><span class="b-sub block">Not your clients, not your team. You can share meals and numbers with your team leader later.</span></span></div>`}
      <div class="err" data-err role="alert" hidden></div>
      <button class="b-btn" type="submit">${c ? 'Save' : 'Start'}</button>
    </form>
    ${c ? html`<button type="button" class="text-btn danger-text" data-act="meDelete">Delete my data</button>` : ''}`, opts: { tab: 'me' } };
}
// the switches follow the chosen plan; hidden ones keep what was set
inputs.mePlanPick = (el) => el.form.querySelectorAll('[data-products]').forEach((x) => { x.hidden = x.dataset.products !== el.value; });
forms.mestart = async (form) => {
  const mode = form.querySelector('[name=mode]:checked')?.value;
  if (!mode) return setFieldError(form, 'Choose one of the three first.');
  if (offlineNote()) return setFieldError(form, 'You are offline. Connect and try again.');
  const c = S.client;
  const restart = c && mode === 'program' && (planMode(c) !== 'program' || isLifestyle(c));
  if (restart && !await confirmSheet({ title: 'Start your 90 days today?', text: 'Today becomes day 1.', yes: 'Start today', no: 'Not yet' })) return;
  setFieldError(form, '');
  await busy(form.querySelector('[type=submit]'), async () => {
    if (!c) S.client = await api.startMyTracking(mode);
    else {
      const flag = (k) => form.querySelector(`[name=${k}]`).checked;
      const keys = { program: ['duo', 'reset', 'omega'], lifestyle: LIFE.map(([k]) => k), free: [] }[mode];
      const patch = { mode, ...Object.fromEntries(keys.map((k) => [k, flag(k)])), ...(restart ? { cold_water: true } : {}) };
      S.client = await api.mergePlan(c.id, patch, { status: mode === 'program' ? 'active' : 'lifestyle', ...(restart ? { start_date: today() } : {}) });
      toast('Saved');
    }
    navigate('#/me');
  }, (m) => setFieldError(form, `${c ? 'Not saved' : 'Could not start'}: ${m} Your choice is still here.`));
};
actions.meDelete = async (el) => {
  if (!await confirmSheet({ title: 'Delete all your data?', text: 'Your meals, photos, numbers and ticks are removed for good. Your coach account stays.', yes: 'Delete everything', no: 'Keep it', danger: true })) return;
  await busy(el, async () => {
    if (offlineNote()) throw new Error('You are offline. Connect and try again.');
    const c = S.client;
    const [posts, photos] = await Promise.all([api.getPosts(c.id, 1000), api.getPhotos(c.id)]);
    const paths = [...new Set([...posts.map((p) => p.photo_path), ...photos.map((p) => p.path)].filter(Boolean))];
    // files first: the right to remove them ends with the record
    if (paths.length) { const { error } = await api.sb.storage.from('photos').remove(paths); if (error) throw new Error('The photos could not be removed, so nothing was deleted. ' + error.message); }
    const { data, error } = await api.sb.from('clients').delete().eq('id', c.id).select('id');
    api.invalidate();
    await api.wipeSaved();
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('The record was not deleted. Ask your team leader.');
    S.client = null; day.cid = '';
    toast('Your data is deleted');
    navigate('#/me/start');
  }, (m) => toast('Not deleted: ' + m, 'error'));
};
