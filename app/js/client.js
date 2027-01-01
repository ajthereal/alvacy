/* client.js - the customer's screens: Today, Meals, Progress, Self-check, Coach.
   The coach's own day (me.js) reuses: loadDay, setDayPaint, moments, productRows, takeButton, coachWord, mealGrid, dayLabel. */
import { html, raw, icon, busy, toast, num, fmtNum, fmtDate, fmtDateY, fmtDow, fmtTime, dateOfIso, today, addDays, dayNumber, daysBetween, parseYmd, waLink, coachName, errMsg } from './util.js?v=6';
import * as api from './api.js?v=6';
import { S, setView, actions, inputs, forms, back, avatar, navigate, reroute, sheet, setDirty } from './shell.js?v=6';
import { buildChecklist, doseText, isLifestyle, planMode, shownReorder, doneReviews, coachDone, KIND_LABEL, previousValues, reviewLabel, series, firstLast, KG, buildSheet, hasShake, TAPE, OMRON } from './plan.js?v=6';
import { mealThread, stickerBadge, reactionLabel, loadPeople, photoImg, sheetTable, SLOT, plateJobs } from './shared.js?v=6';
import { sticker, trail, STICKERS } from './art.js?v=6';
import { parseNum } from './checks.js?v=6';
import { mealButton, hasMealDraft, recent, guardNumbers, setFieldError, offlineNote, todaysSelf } from './log.js?v=6';
import { pushCard } from './push.js?v=6';
import { SC_ORDER, SC_HELP, bodySvg } from './guide.js?v=6';

const CHECK = raw('<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (s) => { const d = parseYmd(s); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; };
export const dayLabel = (iso) => { const d = dateOfIso(iso); return d === today() ? 'Today' : d === addDays(today(), -1) ? 'Yesterday' : `${fmtDow(d)} ${fmtDate(d)}`; };
export const chev = html`<span class="chev" aria-hidden="true">›</span>`;
export async function safeUrls(paths) {
  try { return await api.signedUrls(paths); } catch (e) { toast(errMsg(e), 'error'); return {}; }
}

// =================== THE DAY (ticks and meals) ===================
export const day = { cid: '', date: '', done: new Set(), posts: [], took: new Map(), open: new Set(), paint: null };
export async function loadDay(c) {
  const [rows, posts] = await Promise.all([api.getChecklist(c.id, today()), api.getPosts(c.id)]);
  if (day.cid !== c.id || day.date !== today()) Object.assign(day, { cid: c.id, date: today(), took: new Map(), open: new Set() });
  day.done = new Set(rows.filter((r) => r.done).map((r) => r.item));
  day.posts = posts.filter((p) => p.kind === 'meal' && dateOfIso(p.created_at) === today()).reverse();
}
export const setDayPaint = (fn) => { day.paint = fn; };
function repaintDay() {
  const a = document.activeElement;
  const key = a?.dataset?.key;
  S.keepScroll = true;
  const v = day.paint();
  setView(v.html, v.opts);
  if (key) (document.querySelector(`[data-key="${CSS.escape(key)}"]`) || document.querySelector('.moment.now'))?.focus({ preventScroll: true });
}

export const productRows = (items, notes = []) => html`<ul class="items">${items.map((i) => html`<li><button type="button" class="item" data-act="tick" data-key="${i.key}" role="checkbox" aria-checked="${day.done.has(i.key) ? 'true' : 'false'}"><span class="box">${CHECK}</span><span class="grow"><span class="item-n">${i.name}</span><span class="b-sub block">${doseText(i)}</span></span></button></li>`)}
  ${notes.map((n) => html`<li class="item-note b-sub"><b>${n.name}:</b> ${n.dose.replace('Photograph it in Meals.', 'Take a photo of it.')}</li>`)}</ul>`;
export function takeButton(id, items, cls = '', label = '') {
  const all = items.every((i) => day.done.has(i.key));
  if (all && !day.took.has(id)) return '';
  return html`<button type="button" class="pill ${cls}" data-act="${all ? 'untakeAll' : 'takeAll'}" data-m="${id}" data-keys="${items.map((i) => i.key).join('|')}" data-key="take-${id}">${all ? 'Undo' : label || (items.length === 1 ? 'I took it' : `I took all ${items.length}`)}</button>`;
}
async function setMany(keys, on) {
  keys.forEach((k) => (on ? day.done.add(k) : day.done.delete(k)));
  repaintDay();
  const cid = day.cid, date = day.date;
  const results = await Promise.allSettled(keys.map((k) => api.setCheck(cid, date, k, on)));
  const failed = keys.filter((k, i) => results[i].status === 'rejected');
  if (!failed.length) return;
  failed.forEach((k) => (on ? day.done.delete(k) : day.done.add(k)));
  repaintDay();
  toast(`Could not save ${failed.length === 1 ? 'that tick' : failed.length + ' ticks'}: ${errMsg(results.find((r) => r.status === 'rejected').reason)} ${offlineNote()}Tap again.`, 'error');
}
actions.tick = (el) => { const k = el.dataset.key; return setMany([k], !day.done.has(k)); };
actions.takeAll = (el) => {
  const fresh = el.dataset.keys.split('|').filter((k) => !day.done.has(k));
  day.took.set(el.dataset.m, fresh);
  return setMany(fresh, true);
};
actions.untakeAll = (el) => { const keys = day.took.get(el.dataset.m) || []; day.took.delete(el.dataset.m); return setMany(keys, false); };
actions.openItems = (el) => { const id = el.dataset.m; day.open.has(id) ? day.open.delete(id) : day.open.add(id); repaintDay(); };
actions.undoMeal = async (el) => {
  await busy(el, async () => {
    const { warning } = await api.deletePost(recent.post);
    recent.post = null;
    toast(warning || 'Meal removed', warning ? 'error' : 'ok');
    S.keepScroll = true; reroute();
  }, (m) => toast('The meal was not removed: ' + m, 'error'));
};

// The newest thing a coach said or sent on this person's meals in the last `days` days, or null.
async function newestWord(c, days) {
  const [posts, comments, reactions] = await Promise.all([api.getPosts(c.id), api.getComments(c.id), api.getReactions(c.id)]);
  const since = addDays(today(), 1 - days);
  const fresh = (x) => x.post_id && x.author_id !== c.user_id && dateOfIso(x.created_at) >= since && posts.some((p) => p.id === x.post_id);
  const all = [...comments, ...reactions].filter(fresh).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const newest = all[all.length - 1];
  if (!newest) return null;
  const post = posts.find((p) => p.id === newest.post_id);
  const said = comments.filter((x) => x.post_id === post.id && x.author_id === newest.author_id).pop();
  const who = (await loadPeople([newest.author_id]))[newest.author_id];
  const stk = reactions.filter((r) => r.post_id === post.id && r.author_id !== c.user_id).pop();
  const what = post.slot ? SLOT[post.slot].toLowerCase() : 'post';
  return { post, who, stk, what, when: newest.created_at, text: said ? said.body : `Sent you "${reactionLabel(newest.kind)}"` };
}
export async function coachWord(c) {
  const w = await newestWord(c, 3);
  if (!w) return '';
  return html`<a class="b-card coach-word" href="#/post/${w.post.id}" data-reply="${w.post.id}">${avatar(w.who || 'Coach', 'md')}
    <span class="grow"><span class="b-sub block">${coachName(w.who?.full_name)}, on your ${w.what}</span><span class="row-t clamp">${w.text}</span></span>
    ${w.stk ? sticker(w.stk.kind, 40) : ''}<span class="word-reply">Reply</span></a>`;
}

// =================== TODAY ===================
let td = null; // {reviews, word, push}
const phase = () => { const h = new Date().getHours(); return h < 11 ? 'morning' : h < 15 ? 'lunch time' : h < 18 ? 'afternoon' : 'evening'; };

export async function todayView() {
  const c = S.client;
  const [, reviews, word, push] = await Promise.all([loadDay(c), api.getReviews(c.id), coachWord(c), pushCard()]);
  td = { reviews, word, push };
  setDayPaint(todayPage);
  return todayPage();
}
// the day in three moments, with each one's products
export function moments(c) {
  const groups = buildChecklist(c);
  const of = (...names) => ({ items: groups.filter((g) => names.includes(g.name)).flatMap((g) => g.items), notes: groups.filter((g) => names.includes(g.name)).flatMap((g) => g.notes) });
  const cold = (c.plan || {}).cold_water ? 'cold water only' : '';
  const lunch = { id: 'lunch', title: 'Lunch', meal: 'lunch', hint: 'half protein, then greens, then rice' };
  if (planMode(c) === 'program' && !isLifestyle(c)) {
    return [
      { id: 'morning', title: 'Morning', meal: 'breakfast', hint: cold || 'protein first', ...of('Morning', 'Breakfast') },
      { ...lunch, ...of('Noon') },
      { id: 'afternoon', title: 'Afternoon', hint: cold || 'fruit if you are hungry', ...of('Afternoon') },
    ].filter((m) => m.meal || m.items.length);
  }
  return [
    { id: 'morning', title: 'Breakfast', meal: 'breakfast', hint: cold || 'protein first', ...of('Breakfast') },
    { ...lunch, ...of('Lunch') },
    { id: 'dinner', title: 'Dinner', hint: hasShake(c) ? 'TrimShake is your dinner' : cold, ...of('Dinner') },
  ].filter((m) => m.meal || m.items.length);
}
function momentState(m) {
  const post = m.meal ? day.posts.find((p) => p.slot === m.meal) : null; // the first one counts
  const taken = m.items.filter((i) => day.done.has(i.key)).length;
  return { post, taken, finished: taken === m.items.length && (!m.meal || !!post) };
}
function currentMoment(list) {
  const h = new Date().getHours();
  const late = list.findIndex((m) => m.id === 'afternoon' || m.id === 'dinner');
  const from = h < 11 ? 0 : h < 15 ? list.findIndex((m) => m.id === 'lunch') : late < 0 ? list.length - 1 : late;
  // a second photo of the same meal does not reopen it
  const fresh = recent.post && list.find((m) => m.meal === recent.post.slot && momentState(m).post?.id === recent.post.id);
  return fresh || list.slice(Math.max(0, from)).find((m) => !momentState(m).finished) || list.find((m) => !momentState(m).finished) || null;
}
const namesOf = (items) => items.map((i) => i.name).join(', ');
const toggle = (m, st, cls = '') => html`<button type="button" class="inline-link ${cls}" data-act="openItems" data-m="${m.id}" data-key="open-${m.id}" aria-expanded="${day.open.has(m.id) ? 'true' : 'false'}">${day.open.has(m.id) ? 'Hide' : st.finished ? 'See each one' : 'One by one'}</button>`;
function sentRow(m, post, c) {
  const p = post.plate;
  const guess = p ? ` App's guess: ${Math.round(p.protein)}% protein.` : plateJobs.get(post.id)?.state === 'failed' ? ' The app could not check this plate. Tap to try again.' : '';
  return html`<div class="sent-row">${photoImg('', SLOT[m.meal] + ' photo', 'sent-img', post.photo_path)}
    <a class="grow" href="#/post/${post.id}"><span class="row-t block">${c.is_self ? 'Logged' : 'Sent to your coach'}</span><span class="b-sub block">${fmtTime(post.created_at)}.${guess}</span></a>
    ${recent.post?.id === post.id ? html`<button type="button" class="inline-link danger" data-act="undoMeal" data-key="undo-meal">Undo</button>` : ''}</div>`;
}
const photoCta = (m, cls) => (hasMealDraft() ? html`<button type="button" class="b-btn ${cls}" data-act="mealResume" data-key="photo-${m.meal}">${icon('camera')}<span>Finish your meal</span></button>` : mealButton(m.meal, `Photograph ${m.meal}`, cls));
function momentCard(m, now, c) {
  const st = momentState(m);
  const open = day.open.has(m.id);
  if (m === now) {
    return html`<section class="b-card now moment" tabindex="-1" aria-label="${m.title}, now">
      <div class="moment-head"><h2>${m.title}</h2>${m.hint ? html`<span class="b-sub">${m.hint}</span>` : ''}</div>
      ${m.meal ? (st.post ? sentRow(m, st.post, c) : photoCta(m, '')) : ''}
      ${m.items.length ? html`<div class="take-row ${m.meal ? 'split' : ''}"><div class="grow"><span class="b-sub block">${st.taken ? `${st.taken} of ${m.items.length} taken` : namesOf(m.items)}</span>${toggle(m, st)}</div>
        ${takeButton(m.id, m.items, m.meal ? '' : 'solid')}</div>` : ''}
      ${open ? productRows(m.items, m.notes) : ''}
    </section>`;
  }
  if (st.finished) {
    const n = m.items.length;
    const meal = st.post ? (n ? `${m.meal}, ${fmtTime(st.post.created_at)}` : `photo ${c.is_self ? 'logged' : 'sent'}, ${fmtTime(st.post.created_at)}`) : '';
    const text = [n ? `${n} product${n > 1 ? 's' : ''}` : '', meal].filter(Boolean).join(' and ');
    return html`<section class="b-card moment done" aria-label="${m.title}, done"><div class="moment-row">
      <span class="done-mark">${CHECK}</span>
      <div class="grow"><span class="row-t block">${m.title}, all done</span><span class="b-sub block">${text.charAt(0).toUpperCase() + text.slice(1)}</span>${n ? toggle(m, st) : ''}</div>
      ${day.took.has(m.id) ? takeButton(m.id, m.items) : st.post ? html`<a class="thumb-link" href="#/post/${st.post.id}">${photoImg('', SLOT[m.meal] + ' photo', 'thumb', st.post.photo_path)}</a>` : ''}</div>
      ${open ? productRows(m.items, m.notes) : ''}</section>`;
  }
  return html`<section class="b-card moment" aria-label="${m.title}"><div class="moment-row">
    <div class="grow"><span class="row-t block">${m.title}</span>
      ${m.items.length ? html`<span class="b-sub block">${st.taken ? `${st.taken} of ${m.items.length} taken` : namesOf(m.items)} ${toggle(m, st)}</span>` : ''}
      ${m.meal ? html`<span class="b-sub block">${st.post ? `Photo sent, ${fmtTime(st.post.created_at)}` : m.items.length ? '' : 'Photograph your plate when you eat'}</span>` : ''}</div>
    ${m.items.length ? takeButton(m.id, m.items) : ''}
    ${m.meal && !st.post && !m.items.length ? mealButton(m.meal, 'Photo', 'ghost pill-btn') : ''}</div>
    ${m.meal && !st.post && m.items.length ? mealButton(m.meal, `Add ${m.meal} photo`, 'ghost small') : ''}
    ${open ? productRows(m.items, m.notes) : ''}</section>`;
}
function todayPage() {
  const c = S.client, n = dayNumber(c);
  const mode = planMode(c);
  const stopped = c.status === 'paused' || c.status === 'done';
  const early = c.start_date > today();
  const list = stopped || early ? [] : moments(c);
  const now = currentMoment(list);
  const part = phase();
  const title = early ? html`You start on <em>${longDate(c.start_date)}</em>.`
    : stopped ? html`Your plan is <em>${c.status === 'paused' ? 'paused' : 'finished'}</em>.`
      : mode === 'program' && n > 90 ? html`Day 90 <em>done</em>.`
        : mode === 'program' && !isLifestyle(c) ? html`Day ${n}, <em>${part}</em>.`
          : part === 'lunch time' ? html`Lunch <em>time</em>.` : html`Good <em>${part}</em>.`;
  const lastW = doneReviews(td.reviews).filter((r) => num(r.weight) !== null).pop();
  const ago = lastW ? daysBetween(lastW.review_date, today()) : null;
  const weightText = ago === null ? 'One number, ten seconds.' : ago === 0 ? `Logged today, ${fmtNum(lastW.weight)} kg.` : `One number, ten seconds. Last was ${fmtNum(lastW.weight)} kg.`;
  const allDone = list.length && list.every((m) => momentState(m).finished);
  return { html: html`
    <div class="today-head"><h1 class="b-display">${title}</h1>${trail(c, td.reviews)}</div>
    ${early || stopped ? html`<p class="b-lede pull">${early ? 'Your coach will guide your first day.' : 'Message your coach when you are ready.'}</p>` : ''}
    ${td.word}
    ${allDone ? html`<p class="b-lede pull" role="status"><b>Everything is logged.</b> Nice work.</p>` : ''}
    ${list.map((m) => momentCard(m, now, c))}
    ${mode !== 'free' && isLifestyle(c) && !stopped ? html`<div class="b-card pad"><p class="row-t">Lifestyle plan</p><p class="b-sub">Next reorder: ${fmtDateY(shownReorder(c))}. Message your coach a week before.</p></div>` : ''}
    <a class="b-card b-row weight-row" href="#/weigh"><span class="grow"><span class="row-t block">This week's weight</span><span class="b-sub block">${weightText}</span></span>${chev}</a>
    ${td.push || ''}`, opts: { tab: 'today' } };
}

// =================== MEALS ===================
export function mealGrid(posts, reactions, comments, { byDay = true, skipDay = '' } = {}) {
  const groups = [];
  posts.forEach((p) => {
    const label = byDay ? dayLabel(p.created_at) : '';
    if (!groups.length || groups[groups.length - 1].label !== label) groups.push({ label, posts: [] });
    groups[groups.length - 1].posts.push(p);
  });
  return groups.map((g) => html`${g.label && g.label !== skipDay ? html`<h2 class="lab">${g.label}</h2>` : ''}<div class="meal-grid">${g.posts.map((p) => {
    const stk = reactions.filter((r) => r.post_id === p.id && r.author_id !== p.author_id && STICKERS.some((s) => s.kind === r.kind)).pop();
    const n = comments.filter((x) => x.post_id === p.id).length;
    const kind = p.kind === 'meal' ? SLOT[p.slot] || 'Meal' : p.kind === 'weighin' ? 'Weigh-in' : 'Note';
    const note = stk ? reactionLabel(stk.kind) : n ? `${n} ${n > 1 ? 'replies' : 'reply'}` : fmtTime(p.created_at);
    return byDay
      ? html`<a class="b-card meal-tile" href="#/post/${p.id}">${photoImg('', `${kind} photo`, 'tile-img', p.photo_path)}<span class="tile-t">${kind}</span><span class="tile-s">${note}</span></a>`
      : html`<a class="own-tile" href="#/post/${p.id}">${photoImg('', `${kind} photo`, 'tile-img', p.photo_path)}<span>${dateOfIso(p.created_at) === today() ? 'Today' : daysBetween(dateOfIso(p.created_at), today()) < 7 ? fmtDow(dateOfIso(p.created_at)) : fmtDate(dateOfIso(p.created_at))} ${fmtTime(p.created_at)}</span></a>`;
  })}</div>`);
}
export async function mealsView() {
  const c = S.client;
  const [posts, reactions, comments] = await Promise.all([api.getPosts(c.id), api.getReactions(c.id), api.getComments(c.id)]);
  const [first, ...rest] = posts;
  const people = first ? await loadPeople([c.main_coach_id, ...comments.filter((x) => x.post_id === first.id).map((x) => x.author_id), ...reactions.filter((x) => x.post_id === first.id).map((x) => x.author_id)]) : {};
  const kind = first && (first.kind === 'meal' ? SLOT[first.slot] || 'Meal' : first.kind === 'weighin' ? 'Weigh-in' : 'Note');
  return { html: html`
    <h1 class="b-display">Your <em>meals</em>.</h1>
    ${hasMealDraft() ? html`<button type="button" class="b-btn" data-act="mealResume">Finish your meal post</button>` : ''}
    ${first ? html`<article class="b-card meal-card latest">
      ${first.photo_path ? html`<div class="meal-photo"><a href="#/post/${first.id}">${photoImg('', kind + ' photo', '', first.photo_path)}</a>${stickerBadge(reactions, first)}</div>` : ''}
      <div class="meal-body"><div><h2 class="row-t">${kind}</h2><p class="b-sub">${dayLabel(first.created_at)}, ${fmtTime(first.created_at)}</p>${first.caption ? html`<p class="b-label">${first.caption}</p>` : ''}</div>
        ${mealThread(first, { client: c, comments, reactions, people })}</div></article>
      ${mealGrid(rest, reactions, comments)}`
      : html`<div class="b-card pad stack-sm empty"><p class="row-t">No meals yet.</p><p class="b-sub">Photograph your next plate. Your coach replies here.</p>${hasMealDraft() ? '' : mealButton('', 'Photograph a meal')}</div>`}`, opts: { tab: 'meals' } };
}

// =================== PROGRESS ===================
const PM = {
  weight: { label: 'Weight', f: 'weight', unit: 'kg', down: true, say: (d) => [`${d.toFixed(1)} kg`, 'down', 'up'] },
  body_fat: { label: 'Body fat', f: 'body_fat', unit: '%', down: true, say: (d) => [`${d.toFixed(1)} points`, 'down', 'up'] },
  muscle: { label: 'Muscle', f: 'muscle', unit: '%', down: false, say: (d) => [`${d.toFixed(1)} points`, 'down', 'up'] },
  navel: { label: 'Waist', f: 'navel', unit: 'cm', down: true, say: (d) => [`${Number(d.toFixed(1))} cm`, 'smaller', 'bigger'] },
};
let pr = 'weight';
function chart(points) {
  const shown = points.length > 6 ? [points[0], ...points.slice(-5)] : points;
  const vs = shown.map((p) => p.v); const lo = Math.min(...vs), hi = Math.max(...vs), r = hi - lo || 1;
  const x = (i) => (shown.length === 1 ? 168 : 20 + (i * 296) / (shown.length - 1));
  const y = (v) => 24 + ((hi - v) / r) * 78;
  const n = (v) => +v.toFixed(1);
  const line = shown.map((p, i) => `${i ? 'L' : 'M'}${n(x(i))} ${n(y(p.v))}`).join(' ');
  const dots = shown.map((p, i) => `<circle cx="${n(x(i))}" cy="${n(y(p.v))}" r="5.5" fill="${p.self ? '#fff' : '#172554'}" stroke="#172554" stroke-width="2"/><text x="${n(x(i))}" y="${n(y(p.v) - 13)}" text-anchor="middle" font-size="13" font-weight="500" fill="#172554">${fmtNum(p.v)}</text>`).join('');
  const labels = shown.map((p, i) => `<text x="${n(x(i))}" y="136" text-anchor="middle" font-size="12" fill="#5B6478">${p.date === today() ? 'Today' : fmtDate(p.date)}</text>`).join('');
  return raw(`<svg class="pchart" viewBox="0 0 336 142" role="img" aria-label="${shown.length} readings, from ${fmtNum(shown[0].v)} to ${fmtNum(shown[shown.length - 1].v)}"><path d="${line}" fill="none" stroke="#172554" stroke-width="2.2" stroke-linejoin="round"/>${dots}${labels}</svg>`);
}
const change = (reviews, m) => { const s = series(reviews, m.f); return s.length > 1 ? Math.round((s[s.length - 1].v - s[0].v) * 10) / 10 : null; };

export async function progressView() {
  const c = S.client;
  const [reviews, photos, people] = await Promise.all([api.getReviews(c.id), api.getPhotos(c.id), loadPeople([c.main_coach_id])]);
  const sheetOpen = location.hash.includes('?sheet');
  if (sheetOpen) {
    return { html: html`${back('#/progress', 'Progress')}<h1 class="b-display flow-title">13-week <em>sheet</em></h1><p class="b-sub">Slide sideways to see every week.</p>${sheetTable(buildSheet(c, reviews))}`, opts: { tab: 'progress', wide: true } };
  }
  const have = Object.keys(PM).filter((k) => series(reviews, PM[k].f).length);
  if (!have.includes(pr)) pr = have[0] || 'weight';
  const coach = people[c.main_coach_id];
  const planned = reviews.filter((r) => r.status === 'planned' && r.review_date >= today())[0];
  const next = planned ? html`<div class="b-row">${avatar(coach || 'Coach', 'md')}<span class="grow"><span class="row-t block">Next review, ${fmtDow(planned.review_date) === 'Sat' ? 'Saturday' : fmtDow(planned.review_date)} ${fmtDate(planned.review_date)}</span><span class="b-sub block">With ${coachName(coach?.full_name)}. Bring your Omron, wear fitted clothes.</span></span></div>` : '';
  if (!have.length) {
    return { html: html`<h1 class="b-display">Your numbers <em>start here</em>.</h1>
      <div class="b-card pad stack"><p class="b-lede">Weigh yourself once and your line begins. Your coach adds the rest at your first review.</p><a class="b-btn" href="#/weigh">Weigh in now</a></div>
      ${next ? html`<div class="b-card">${next}</div>` : ''}`, opts: { tab: 'progress' } };
  }
  const m = PM[pr]; const pts = series(reviews, m.f); const d = change(reviews, m);
  const [amount, less, more] = d === null ? ['', '', ''] : m.say(Math.abs(d));
  const head = d === null ? html`Your <em>starting point</em>.` : d === 0 ? html`Holding <em>steady</em>.` : html`${amount} <em>${d < 0 ? less : more}</em>.`;
  const better = Object.values(PM).filter((x) => { const v = change(reviews, x); return v !== null && v !== 0 && (x.down ? v < 0 : v > 0); }).length;
  const since = pts[0].date <= c.start_date ? `Since day 1, on ${longDate(c.start_date)}.` : `Since ${longDate(pts[0].date)}.`;
  const words = ['', 'One thing', 'Two things', 'Three things', 'Four things'];
  const rest = d === null ? `${fmtNum(pts[0].v)} ${m.unit} on ${longDate(pts[0].date)}. The next one draws your line.` : better ? `${words[better]} moved the right way.` : 'One week is only one dot on the line.';
  const withPhotos = coachDone(reviews).filter((r) => photos.some((p) => p.review_id === r.id && ['front', 'back', 'left', 'right'].includes(p.kind)));
  const rows = coachDone(reviews).map((r) => ({ done: true, title: reviewLabel(c, r, reviews), sub: `${fmtDate(r.review_date)}${num(r.weight) !== null ? `, ${fmtNum(r.weight)} kg` : ''}` }));
  reviews.filter((r) => r.status === 'planned' && r.review_date >= today()).forEach((r) => rows.push({ title: r.kind === 'close' ? 'Day 90 close' : KIND_LABEL[r.kind] || 'Review', sub: fmtDate(r.review_date) }));
  if (planMode(c) === 'program' && dayNumber(c) <= 90 && !reviews.some((r) => r.kind === 'close')) rows.push({ title: 'Day 90 close', sub: fmtDateY(addDays(c.start_date, 89)) });
  const kgField = Object.keys(KG).find((k) => KG[k] === m.f);
  const kg = kgField ? firstLast(reviews, kgField) : { n: 0 };
  const what = pr === 'muscle' ? 'muscle' : 'fat';
  const inKg = !kg.n ? '' : kg.n === 1 ? `In kg: ${fmtNum(kg.first)} kg of ${what}.` : `In kg: ${fmtNum(kg.first)} kg of ${what} at the start, ${fmtNum(kg.last)} kg now.`;
  return { html: html`
    <h1 class="b-display">${head}</h1>
    <p class="b-lede pull">${d === null ? '' : html`<b>${since}</b> `}${rest}</p>
    <div class="seg" role="group" aria-label="Which number">${have.map((k) => html`<button type="button" data-act="progMetric" data-m="${k}" aria-pressed="${pr === k ? 'true' : 'false'}">${PM[k].label}</button>`)}</div>
    <div class="b-card chart-card">${chart(pts)}${inKg ? html`<p class="b-sub">${inKg}</p>` : ''}<p class="b-sub">Filled dot: measured at a coach review. Open dot: weighed at home.</p></div>
    ${next || withPhotos.length ? html`<div class="b-card">${next}
      ${withPhotos.length ? html`<a class="b-row" href="#/compare"><span class="grow"><span class="row-t block">See your photos side by side</span><span class="b-sub block">${withPhotos.length === 1 ? reviewLabel(c, withPhotos[0], reviews) : `${reviewLabel(c, withPhotos[0], reviews)} and ${reviewLabel(c, withPhotos[withPhotos.length - 1], reviews).toLowerCase()}`}</span></span>${chev}</a>` : ''}</div>` : ''}
    ${rows.length ? html`<h2 class="lab">${planMode(c) === 'program' && dayNumber(c) <= 90 ? 'Your 90 days' : 'Your reviews'}</h2>
    <ol class="b-card">${rows.map((r) => html`<li class="b-row"><span class="tl ${r.done ? 'done' : ''}">${r.done ? CHECK : ''}</span><span class="grow"><span class="row-t block">${r.title}<span class="vh">${r.done ? ', done' : ', to come'}</span></span><span class="b-sub block">${r.sub}</span></span></li>`)}</ol>` : ''}
    <div class="b-card"><a class="b-row" href="#/readings"><span class="grow"><span class="row-t block">My readings</span><span class="b-sub block">Fix or delete a weigh-in</span></span>${chev}</a>
      <a class="b-row" href="#/progress?sheet"><span class="grow"><span class="row-t block">13-week sheet</span><span class="b-sub block">Every number, week by week</span></span>${chev}</a></div>`, opts: { tab: 'progress' } };
}
actions.progMetric = (el) => {
  pr = el.dataset.m; S.keepScroll = true; reroute();
  requestAnimationFrame(() => setTimeout(() => document.querySelector(`[data-act="progMetric"][data-m="${pr}"]`)?.focus({ preventScroll: true }), 30));
};

// =================== SELF-CHECK ===================
const self = { cid: '', step: 0, vals: {}, accepted: {}, prev: {}, entry: null };
export async function selfCheckView() {
  const c = S.client;
  // a coach's own record has the full check instead, with Omron photos and body photos
  if (c.is_self) { location.replace('#/me/check'); return { html: '', opts: { tab: 'me' } }; }
  const reviews = await api.getReviews(c.id);
  self.entry = todaysSelf(reviews);
  self.prev = previousValues(reviews, self.entry?.id);
  if (self.cid !== c.id || !S.dirty.has('selfcheck')) {
    const fields = [...OMRON.map((o) => o.f), ...SC_ORDER];
    Object.assign(self, { cid: c.id, step: 0, accepted: {}, vals: Object.fromEntries(fields.filter((f) => num(self.entry?.[f]) !== null).map((f) => [f, String(num(self.entry[f]))])) });
  }
  return selfPage();
}
function selfPage() {
  const steps = 1 + SC_ORDER.length;
  const row = (f, label, unit, d, title) => html`<label class="b-row num-row"><span class="grow"><b class="row-t">${title || label}${unit ? ', ' + unit : ''}</b><span class="b-sub block">${self.prev[f] != null ? 'Last ' + fmtNum(self.prev[f], d) : 'Not measured yet'}</span></span><input class="numin" inputmode="decimal" autocomplete="off" data-on="scVal" data-f="${f}" value="${self.vals[f] ?? ''}" aria-label="${label}"></label>`;
  let body;
  if (self.step === 0) {
    body = html`<h1 class="b-display flow-title">Your <em>Omron</em> numbers</h1><p class="b-lede pull">All optional. Type what your scale shows and skip the rest.</p>
      <div class="b-card">${OMRON.map((o) => row(o.f, o.label, o.unit, o.d))}</div>`;
  } else {
    const f = SC_ORDER[self.step - 1]; const t = TAPE.find((x) => x.f === f);
    body = html`<p class="b-sub">Tape ${self.step} of ${SC_ORDER.length}</p><h1 class="b-title"><em>${t.label}</em></h1><div class="b-card pad center">${bodySvg(f)}</div>
      <ol class="b-card steps">${SC_HELP[f].map((s) => html`<li class="b-row">${s}</li>`)}</ol>
      <div class="b-card">${row(f, t.label, 'cm', 1, 'Your measurement')}</div>`;
  }
  const last = self.step === steps - 1;
  return { html: html`${back('#/progress', 'Cancel')}
    <form class="stack" data-form="selfcheck" novalidate>${body}<div data-warn></div><div class="err" data-err role="alert" hidden></div>
    ${self.step === 0 ? html`<button class="b-btn" type="submit" value="save">Save</button><button class="b-btn ghost" type="button" data-act="scNext">Add tape measurements</button>`
      : html`<button class="b-btn" type="${last ? 'submit' : 'button'}" ${last ? '' : raw('data-act="scNext"')}>${last ? 'Save' : 'Next'}</button>
    ${last ? '' : html`<button class="b-btn ghost" type="submit">Save and finish</button>`}
    <button class="text-btn" type="button" data-act="scBack">Back</button>`}</form>`, opts: { flow: true } };
}
const goStep = (n) => { self.step = n; const v = selfPage(); setView(v.html, v.opts); };
inputs.scVal = (el) => { self.vals[el.dataset.f] = el.value; delete self.accepted[el.dataset.f]; setDirty('selfcheck'); el.closest('form').querySelector('[data-warn]').innerHTML = ''; };
const scCheck = (form, fields, retry) => guardNumbers(form, fields.map((f) => ({ f, value: self.vals[f] })), self.prev, self.accepted, retry);
actions.scNext = (el) => {
  const form = el.closest('form');
  const fields = self.step === 0 ? OMRON.map((o) => o.f) : [SC_ORDER[self.step - 1]];
  if (scCheck(form, fields, () => goStep(self.step + 1))) goStep(self.step + 1);
};
actions.scBack = () => goStep(self.step - 1);
const scSave = async (form) => {
  const fields = [...OMRON.map((o) => o.f), ...SC_ORDER].filter((f) => parseNum(self.vals[f]) !== null);
  setFieldError(form, '');
  if (!fields.length) return setFieldError(form, 'Type at least one number before saving.');
  // a number from an earlier step needs its own screen for the warning to fix it
  const bad = fields.find((f) => !form.querySelector(`input[data-f="${f}"]`) && !quietOk(f));
  if (bad) { goStep(OMRON.some((o) => o.f === bad) ? 0 : SC_ORDER.indexOf(bad) + 1); return scSave(document.querySelector('form[data-form="selfcheck"]')); }
  const here = fields.filter((f) => form.querySelector(`input[data-f="${f}"]`));
  if (!scCheck(form, here, () => scSave(form))) return;
  if (offlineNote()) return setFieldError(form, 'You are offline. Your numbers are still here. Connect and tap Save again.');
  await busy(form.querySelector('[type=submit]'), async () => {
    const row = { client_id: self.cid, kind: 'self', status: 'done', review_date: today(), created_by: S.me.id };
    [...OMRON.map((o) => o.f), ...SC_ORDER].forEach((f) => { const v = parseNum(self.vals[f]); if (v !== null || (self.entry && f in self.vals)) row[f] = v; });
    await api.saveReview(self.entry?.id || null, row);
    Object.assign(self, { step: 0, vals: {}, accepted: {} }); setDirty('selfcheck', false);
    toast('Numbers saved');
    navigate('#/progress');
  }, (m) => setFieldError(form, `Your numbers were not saved: ${m} They are still here.`));
};
const quietOk = (f) => { const d = document.createElement('div'); d.innerHTML = '<div data-warn></div>'; return guardNumbers(d, [{ f, value: self.vals[f] }], self.prev, self.accepted, () => {}); };
forms.selfcheck = scSave;

// =================== COACH TAB ===================
let ct = null; // {coach, phone}
export async function coachTabView() {
  const c = S.client;
  const [helpers, reviews] = await Promise.all([api.getHelpers([c.id]), api.getReviews(c.id)]);
  const by = await loadPeople([c.main_coach_id, ...helpers.map((h) => h.coach_id)]);
  const main = by[c.main_coach_id];
  const name = main ? coachName(main.full_name) : 'Your coach';
  const notes = coachDone(reviews).filter((r) => r.note).reverse();
  const word = await newestWord(c, 14);
  const urls = word?.post.photo_path ? await safeUrls([word.post.photo_path]) : {};
  const wa = main?.phone ? waLink(main.phone, `Hi ${name}, `) : '';
  ct = { name, wa };
  const helped = helpers.map((h) => (by[h.coach_id] ? coachName(by[h.coach_id].full_name) : '')).filter(Boolean).join(' and ');
  const noteTitle = (r) => `${reviewLabel(c, r, reviews)}, ${fmtDate(r.review_date)}`;
  const help = (href, title, sub) => html`<a class="b-row" href="${href}"><span class="grow"><span class="row-t block">${title}</span><span class="b-sub block">${sub}</span></span>${chev}</a>`;
  return { html: html`
    <h1 class="b-display">Your <em>coach</em>.</h1>
    <section class="b-card coach-card"><div class="coach-id">${avatar(main || 'Coach', 'xl')}<div class="grow"><h2>${name}</h2>${helped ? html`<p class="b-sub">Helped by ${helped}</p>` : ''}</div></div>
      ${wa ? html`<a class="b-btn" href="${wa}" target="_blank" rel="noopener">Message on WhatsApp</a>` : html`<p class="b-sub">${main ? `${name} has not added a WhatsApp number yet.` : 'Your coach details did not load. Check your connection and try again.'}</p>`}</section>
    ${word ? html`<h2 class="lab">Latest from your coach</h2>
    <div class="b-card pad stack-sm latest-word"><div class="word-row">${word.post.photo_path ? html`<a href="#/post/${word.post.id}">${photoImg(urls[word.post.photo_path], word.what + ' photo', 'thumb')}</a>` : ''}
      <div class="grow"><span class="b-sub block">${coachName(word.who?.full_name)}, on your ${word.what}, ${fmtDate(dateOfIso(word.when))}</span><span class="row-t block">${word.text}</span></div>
      ${word.stk ? sticker(word.stk.kind, 44) : ''}</div>
      <a class="b-btn ghost" href="#/post/${word.post.id}" data-reply="${word.post.id}">Reply</a></div>` : ''}
    <h2 class="lab">What we agreed</h2>
    ${notes.length ? html`<div class="b-card pad"><p class="b-sub">${noteTitle(notes[0])}</p><p class="agreed">${notes[0].note}</p></div>
      ${notes.length > 1 ? html`<div class="b-card">${notes.slice(1).map((r) => html`<details class="note-d"><summary class="b-row"><span class="grow"><span class="row-t block">${noteTitle(r)}</span><span class="b-sub one-line">${r.note}</span></span>${chev}</summary><p class="pad b-label note-text">${r.note}</p></details>`)}</div>` : ''}`
      : html`<div class="b-card pad"><p class="b-sub">What you agree on at a review shows up here.</p></div>`}
    <h2 class="lab">Help</h2>
    <div class="b-card">${help('#/guide', 'How to measure my waist, arm and leg', 'Seven points, with drawings')}${help('#/plan', 'Which product, when', 'Your plan, one page')}
      <button type="button" class="b-row" data-act="forgotPw"><span class="grow"><span class="row-t block">I forgot my password</span><span class="b-sub block">${name} can set a new one for you</span></span>${chev}</button></div>`, opts: { tab: 'coach' } };
}
actions.forgotPw = () => sheet(html`<h2 class="sheet-title">Forgot your <em>password</em>?</h2>
  <p class="b-lede">${ct.name} can set a new one for you. Send a short message and ask.</p>
  ${ct.wa ? html`<a class="b-btn" href="${waLink(ct.wa.split('/').pop().split('?')[0], `Hi ${ct.name}, I forgot my password for the Transform app. Can you set a new one for me?`)}" target="_blank" rel="noopener">Ask on WhatsApp</a>` : ''}
  <button type="button" class="b-btn ghost quiet" data-act="sheetClose">Close</button>`, { label: 'Forgot your password' });
