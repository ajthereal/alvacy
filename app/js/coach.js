/* coach.js - the coach side: Needs you, Clients, add client, one client (This week, Numbers, Reviews, Setup;
   a coach's shared own record is read only), daily plan route and the monitoring sheet.
   The review flow lives in review.js, the Team tab in team.js, challenge pack and lifestyle in extras.js.
   Exports homeView clientsView newClientView clientView({id, tab}) planView sheetView loadCoach loadFaces
   coachable(client) weekday(day)
   Home and Clients paint as soon as the rows are in; shell.hydrate() adds the photos afterwards. */
import { html, raw, esc, busy, toast, num, fmtNum, fmtDelta, fmtDate, fmtDateY, fmtTime, fmtDow, dateOfIso, parseYmd, today, dayNumber, daysBetween, addDays, addMonths, waLink, firstName, coachName, errMsg, formError, icon } from './util.js?v=6';
import * as api from './api.js?v=6';
import { S, actions, inputs, forms, back, avatar, chip, lede, reroute, closeSheet, sheet, confirmSheet, setDirty, hydrate } from './shell.js?v=6';
import { computeNeeds, rawReorder, checklistCount, buildSheet, reviewLabel, autoKind, coachDone, doneReviews, firstLast, planMode, isLifestyle, LIFE, lifeOn, lifePlan } from './plan.js?v=6';
import { bookRef, bookSearch, isPaper } from './bookdata.js?v=6';
import { bookRefSheet } from './book.js?v=6';
import { photoImg, sheetTable, SLOT } from './shared.js?v=6';
import { pushCard } from './push.js?v=6';
import { STICKERS, sticker } from './art.js?v=6';
import { weekFor, weekGrid, weekDots } from './week.js?v=6';
import { parseNum } from './checks.js?v=6';

const repaint = () => { closeSheet(); S.keepScroll = true; reroute(); };
export const weekday = (day) => parseYmd(day).toLocaleDateString('en-GB', { weekday: 'long' });
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export function coachable(c) {
  if (!c) throw new Error('This client was not found, or you do not have access.');
  if (c.is_self) throw new Error('This is a coach\'s own record. You can look at what they share, but not change it.');
  return c;
}

// ---------- data for the coach screens ----------
export async function loadCoach() {
  const clients = await api.getClients();
  const ids = clients.map((c) => c.id);
  const since = new Date(Date.now() - 14 * 86400000).toISOString();
  const [reviews, posts, comments, reactions, helpers, ticks] = await Promise.all([
    api.getAllReviews(ids), api.getRecentPosts(ids, since), api.getCommentsFor(ids, since), api.getReactionsFor(ids, since), api.getHelpers(ids),
    api.getTicks(ids, addDays(today(), -14)),
  ]);
  const mine = new Set(helpers.filter((h) => h.coach_id === S.me.id).map((h) => h.client_id));
  clients.forEach((c) => { if (c.main_coach_id === S.me.id) mine.add(c.id); });
  return { clients, reviews, posts, comments, reactions, helpers, ticks, mine };
}
// Leaders: the coaches under `id` at every level, in the same team (the database rule is downline_coach_ids()).
export function downlineOf(uplines, id, coaches) {
  const team = new Set(coaches.map((p) => p.id)); const out = new Set(); let wave = [id];
  for (let i = 0; i < 12 && wave.length; i++) {
    wave = uplines.filter((u) => wave.includes(u.leader_id) && team.has(u.coach_id) && u.coach_id !== id && !out.has(u.coach_id)).map((u) => u.coach_id);
    wave.forEach((x) => out.add(x));
  }
  return out;
}
export async function myGroup() {
  const coaches = S.me.team_id ? await api.getTeamCoaches(S.me.team_id).catch((e) => { console.warn(e); return []; }) : [];
  let uplines = [];
  try { uplines = await api.getUplines(); } catch (e) { console.warn('Leaders could not be loaded:', e); }
  const down = downlineOf(uplines, S.me.id, coaches);
  return { coaches, uplines, down, teamLeader: S.team?.leader_id === S.me.id, leader: S.team?.leader_id === S.me.id || down.size > 0 };
}
// client id -> their profile (for the photo); initials when there is none
export async function loadFaces(clients) {
  const out = {};
  try {
    const list = await api.getProfiles(clients.map((c) => c.user_id).filter(Boolean));
    const by = new Map(list.map((p) => [p.id, p]));
    clients.forEach((c) => { if (by.has(c.user_id)) out[c.id] = by.get(c.user_id); });
  } catch (e) { console.warn(e); }
  return out;
}
const face = (c, faces, cls = '') => avatar({ full_name: c.full_name, avatar_path: faces[c.id]?.avatar_path }, cls);
const two = (title, sub) => html`<span class="grow"><span class="b-label"><b>${title}</b></span><span class="b-sub block">${sub}</span></span>`;
const chev = html`<span class="chev" aria-hidden="true">›</span>`;

const inviteLink = (c) => api.INVITE_BASE + c.invite_token;
const inviteText = (c) => `Hi ${firstName(c.full_name)}, this is your coaching link for #transformwithST. Open it on your phone to create your account: ${inviteLink(c)}`;
const inviteWa = (c) => waLink(c.phone, inviteText(c)) || 'https://wa.me/?text=' + encodeURIComponent(inviteText(c));
const nudgeText = (c) => `Hi ${firstName(c.full_name)}, I have not seen a meal from you in a few days. How are you doing? Send a photo of your next meal in the app, even if it is not perfect.`;
actions.noPhone = () => toast('There is no phone number for this client yet. Add one under Setup, Details.', 'error');

// =================== NEEDS YOU ===================
const sent = new Map();   // post id -> {post, client, index, kind: 'reaction' | 'comment', id, sticker, what}
const lines = new Map();  // post id -> unsent line
const sending = new Set();
let home = null;          // {meals, needs, d, faces, pc, ownPosts, all, open}
window.addEventListener('hashchange', () => { if (location.hash !== '#/home') { sent.clear(); home = null; } });

function mealWhen(post) {
  const days = daysBetween(dateOfIso(post.created_at), today());
  const slot = (SLOT[post.slot] || 'meal').toLowerCase();
  if (days <= 0) return `${slot}, ${fmtTime(post.created_at)}`;
  if (days === 1) return post.slot === 'dinner' ? 'dinner, last night' : `${slot}, yesterday`;
  return `${slot}, ${fmtDate(dateOfIso(post.created_at))}`;
}
function mealCard({ client: c, post }) {
  const done = sent.get(post.id);
  const name = firstName(c.full_name);
  if (done) {
    return html`<div class="b-card queue done">${done.sticker ? sticker(done.sticker, 44) : ''}${two('Sent to ' + name, done.what)}<button type="button" class="linkbtn" data-act="nyUndo" data-post="${post.id}" aria-label="Undo for ${name}">Undo</button></div>`;
  }
  const value = lines.get(post.id) || '';
  return html`<div class="b-card queue">
    <div class="q-head"><a class="q-photo" href="#/post/${post.id}" aria-label="Open ${name}'s meal">${photoImg('', name + '\'s meal', 'q-img', post.photo_path)}</a>
      <div class="grow"><a class="q-name" href="#/client/${c.id}">${c.full_name}</a><span class="b-sub block">Day ${dayNumber(c)}, ${mealWhen(post)}</span>
        ${post.caption ? html`<span class="q-text block">${post.caption}</span>` : ''}
        ${post.plate?.tip ? html`<span class="q-text block">App's guess: ${post.plate.tip}</span>` : ''}</div></div>
    <div class="stk-row q-stk" role="group" aria-label="Send ${name} a sticker">${STICKERS.map((s) => html`<button type="button" class="stk-btn" data-act="nySticker" data-post="${post.id}" data-kind="${s.kind}">${sticker(s.kind, 42)}<span>${s.label}</span></button>`)}</div>
    <form class="reply q-reply" data-form="nyline" data-post="${post.id}" novalidate>
      <input name="body" value="${value}" placeholder="Or write a line" aria-label="Write to ${name}" data-on="nyDraft" data-post="${post.id}" autocomplete="off" enterkeyhint="send">
      <button class="b-btn" type="submit">Send</button></form></div>`;
}

function homeGroups() {
  const n = home.needs;
  const meals = [...home.meals];
  [...sent.values()].sort((a, b) => a.index - b.index).forEach((s) => { if (!meals.some((m) => m.post.id === s.post.id)) meals.splice(s.index, 0, s); });
  // weigh-ins and notes without an answer (meals have their own cards)
  const other = n.answer.map((a) => ({ client: a.client, posts: a.posts.filter((p) => p.kind !== 'meal') })).filter((a) => a.posts.length);
  const rest = [n.review, n.quiet, n.stalled, n.reorder, n.lifeReorder, n.close, other];
  const ids = new Set(rest.flat().map((x) => x.client.id));
  meals.forEach((m) => { if (!sent.has(m.post.id)) ids.add(m.client.id); });
  return { meals, other, total: ids.size, allAnswered: meals.length > 0 && meals.every((m) => sent.has(m.post.id)) };
}

function renderHome() {
  const { needs: n, faces, pc, d } = home;
  const g = homeGroups();
  const title = g.allAnswered ? html`All meals <em>answered</em>.`
    : g.total === 0 ? html`You are <em>all caught up</em>.`
      : html`${g.total} ${g.total === 1 ? 'person' : 'people'} <em>${g.total === 1 ? 'needs you' : 'need you'}</em>.`;
  const people = new Map(); // one card per person, newest meal first
  g.meals.forEach((m) => { if (!people.has(m.client.id)) people.set(m.client.id, []); people.get(m.client.id).push(m); });
  const queue = [...people.values()].map((list) => list.sort((a, b) => b.post.created_at.localeCompare(a.post.created_at)));
  const shown = home.all ? queue : queue.slice(0, 5);
  const person = ([first, ...older]) => {
    if (!older.length) return mealCard(first);
    const id = first.client.id;
    return html`${mealCard(first)}${home.open.has(id) ? older.map(mealCard)
      : html`<button type="button" class="b-btn ghost small more-meals" data-act="nyMore" data-client="${id}">${older.length} more from ${firstName(first.client.full_name)}</button>`}`;
  };
  const group = (label, list, row) => (list.length ? html`<h2 class="lab">${label}</h2><div class="b-card">${list.map(row)}</div>` : '');
  const linkRow = (x, tab = '') => html`<a class="b-row linkrow" href="#/client/${x.client.id}${tab}">${face(x.client, faces)}${two(x.client.full_name, x.text)}${chip(x.tag, x.hot ? 'orange' : 'fill')}</a>`;

  const reviewRow = (x) => {
    const c = x.client;
    const rs = d.reviews.filter((r) => r.client_id === c.id);
    const planned = rs.find((r) => r.id === x.reviewId);
    const soon = planned && planned.review_date > today();
    let text = x.text;
    if (planned) text = `${reviewLabel(c, planned, rs)} ${soon ? 'on ' + weekday(planned.review_date) : planned.review_date === today() ? 'today' : 'was due ' + fmtDate(planned.review_date)}`;
    else if (x.tag === 'Kickstart') text = `Day ${dayNumber(c)}, kickstart not done yet`;
    const href = `#/client/${c.id}/review/${x.reviewId || 'new'}`;
    return html`<div class="b-row"><a class="row-link" href="#/client/${c.id}">${face(c, faces)}${two(c.full_name, text)}</a>
      ${soon ? chip(fmtDate(planned.review_date), 'fill') : html`<a class="b-btn small auto" href="${href}" aria-label="Start review with ${c.full_name}">Start</a>`}</div>`;
  };

  const quietRow = (x) => {
    const c = x.client;
    const week = weekFor(c, d.ticks, d.posts, d.reviews);
    const live = week.days.filter((day) => !day.before);
    const text = !x.invite && week.total && x.gap < 14 ? `${x.text}, products ${plural(live.filter((day) => day.ticks).length, 'day')} of ${live.length}` : x.text;
    const href = x.invite ? inviteWa(c) : waLink(c.phone, nudgeText(c));
    const label = x.invite ? 'Send again' : 'Nudge';
    const aria = x.invite ? `Send the invite to ${c.full_name} again on WhatsApp` : `Nudge ${c.full_name} on WhatsApp`;
    const done = !x.invite && nudged()[c.id] === today();
    return html`<div class="b-row"><a class="row-link" href="#/client/${c.id}">${face(c, faces)}${two(c.full_name, done ? 'Nudged today' : text)}</a>
      ${x.invite && !c.invite_token ? html`<button type="button" class="b-btn ghost small auto" disabled>${label}</button>` : href && done ? html`<a class="linkbtn again" href="${href}" target="_blank" rel="noopener" data-nudge="${c.id}" aria-label="Nudge ${c.full_name} again on WhatsApp">Nudge again</a>`
    : href ? html`<a class="b-btn ghost small auto" href="${href}" target="_blank" rel="noopener" aria-label="${aria}" ${x.invite ? '' : raw(`data-nudge="${esc(c.id)}"`)}>${label}</a>` : html`<button type="button" class="b-btn ghost small auto" data-act="noPhone">${label}</button>`}</div>`;
  };

  return html`
    <h1 class="b-display">${title}</h1>
    ${g.total === 0 && !g.allAnswered ? html`<p class="b-lede">${d.mine.size ? 'Nothing is waiting. Open Clients to say hello.' : 'Add your first client to get started.'}</p>` : ''}
    ${d.mine.size ? '' : html`<a class="b-btn" href="#/clients/new">+ Add client</a>`}
    ${shown.length ? html`<h2 class="lab">Meals waiting for you</h2>${shown.map(person)}
      ${queue.length > shown.length ? html`<button type="button" class="b-btn ghost" data-act="nyAll">Show all ${queue.length}</button>` : ''}` : ''}
    ${group('Reviews', n.review, reviewRow)}
    ${group('Gone quiet', n.quiet, quietRow)}
    ${group('Also waiting for a reply', g.other, (x) => html`<a class="b-row linkrow" href="#/post/${x.posts[0].id}">${face(x.client, faces)}${two(x.client.full_name, plural(x.posts.length, 'update'))}${chev}</a>`)}
    ${group('Stalled', n.stalled, (x) => html`<a class="b-row linkrow" href="#/client/${x.client.id}/numbers">${face(x.client, faces)}${two(x.client.full_name, x.text)}${chev}</a>`)}
    ${group('Reorder soon', n.reorder, linkRow)}
    ${group('Reorder due', n.lifeReorder, linkRow)}
    ${group('Day 90 done without lifestyle', n.close, (x) => linkRow(x, '/reviews'))}
    ${pc}
    ${ownCard()}`;
}

// Nudges sent from this device, so the row can say so for the rest of the day
const NUDGE_KEY = 'st_nudged';
const nudged = () => { try { return JSON.parse(localStorage.getItem(NUDGE_KEY)) || {}; } catch (e) { return {}; } };
document.addEventListener('click', (ev) => {
  const a = ev.target.closest?.('[data-nudge]'); if (!a) return;
  try { localStorage.setItem(NUDGE_KEY, JSON.stringify({ ...nudged(), [a.dataset.nudge]: today() })); } catch (e) { /* private mode */ }
  setTimeout(() => paintHome()); // after the link has opened
});
const INVITE_KEY = 'st_me_invite';
const inviteHidden = () => { try { return localStorage.getItem(INVITE_KEY) === 'off'; } catch (e) { return false; } };
function ownCard() {
  if (S.client) {
    const hour = new Date().getHours();
    const slot = hour < 11 ? 'breakfast' : hour < 16 ? 'lunch' : 'dinner';
    if (!home.ownPosts || home.ownPosts.some((p) => p.kind === 'meal' && p.slot === slot && dateOfIso(p.created_at) === today())) return '';
    return html`<a class="b-card b-row linkrow you" href="#/me">${avatar(S.me)}${two('And you?', SLOT[slot] + ' is not logged yet')}${chev}</a>`;
  }
  if (inviteHidden()) return '';
  return html`<div class="b-card you"><a class="b-row linkrow" href="#/me/start">${avatar(S.me)}${two('And you?', 'Track your own food and weight here too')}${chev}</a>
    <button type="button" class="you-no" data-act="nyNotNow">Not now</button></div>`;
}

const paintHome = () => {
  const main = document.getElementById('main');
  if (S.route === '/home' && home && main) { main.innerHTML = String(renderHome()); hydrate(); }
};

// profiles for every client are asked for together with the rest, not after it
const allFaces = () => api.getClients().then(loadFaces);
export async function homeView() {
  const own = S.client ? api.getPosts(S.client.id, 12).catch((e) => { console.warn(e); return null; }) : null;
  const [d, pc, faces, ownPosts] = await Promise.all([loadCoach(), pushCard(), allFaces(), own]);
  const mineClients = d.clients.filter((c) => d.mine.has(c.id));
  const needs = computeNeeds({ ...d, clients: mineClients }, S.me);
  home = { meals: needs.meals, needs, d, faces, pc, ownPosts, all: home?.all || false, open: home?.open || new Set() };
  return { html: renderHome(), opts: { tab: 'home' } };
}
actions.nyMore = (el) => { home.open.add(el.dataset.client); paintHome(); };
actions.nyAll = () => { home.all = true; paintHome(); };
actions.nyNotNow = () => { try { localStorage.setItem(INVITE_KEY, 'off'); } catch (e) { /* private mode */ } paintHome(); };
inputs.nyDraft = (el) => {
  const id = el.dataset.post;
  if (el.value) lines.set(id, el.value); else lines.delete(id);
  setDirty('line:' + id, !!el.value);
};

async function sendFrom(postId, btn, { kind, body }) {
  if (sending.has(postId) || sent.has(postId)) return;
  const groups = homeGroups();
  const index = groups.meals.findIndex((m) => m.post.id === postId);
  if (index < 0) return;
  const { client, post } = groups.meals[index];
  sending.add(postId);
  await busy(btn, async () => {
    const base = { client_id: client.id, post_id: postId, author_id: S.me.id };
    const row = kind ? await api.addReaction({ ...base, kind }) : await api.addComment({ ...base, body });
    api.notifyBg({ type: kind ? 'reaction' : 'comment', client_id: client.id, target_id: postId });
    sent.set(postId, { post, client, index, kind: kind ? 'reaction' : 'comment', id: row.id, sticker: kind, body, what: kind ? STICKERS.find((s) => s.kind === kind).label : body });
    if (body) { lines.delete(postId); setDirty('line:' + postId, false); }
    paintHome();
    document.querySelector(`[data-act="nyUndo"][data-post="${postId}"]`)?.focus({ preventScroll: true });
  }, (m) => toast(`Your ${kind ? 'sticker' : 'message'} to ${firstName(client.full_name)} was not sent: ${m}${kind ? ' Tap it again.' : ' It is still in the box.'}`, 'error'));
  sending.delete(postId);
}
actions.nySticker = (el) => sendFrom(el.dataset.post, el, { kind: el.dataset.kind });
forms.nyline = async (form) => {
  const body = form.body.value.trim();
  if (!body) return toast('Write something first.', 'error');
  await sendFrom(form.dataset.post, form.querySelector('[type=submit]'), { body });
};
actions.nyUndo = async (el) => {
  const id = el.dataset.post; const s = sent.get(id);
  if (!s) return;
  await busy(el, async () => {
    await (s.kind === 'reaction' ? api.removeReaction(s.id) : api.removeComment(s.id));
    sent.delete(id);
    if (s.body) { lines.set(id, s.body); setDirty('line:' + id, true); }
    paintHome();
    toast('Taken back');
  }, (m) => toast('Undo did not work: ' + m + ' It is still sent.', 'error'));
};

// =================== CLIENTS ===================
const cl = { scope: 'mine', q: '' };
function statusLine(c, rs) {
  const day = 'Day ' + dayNumber(c);
  if (planMode(c) === 'lifestyle') return `Lifestyle, reorder ${fmtDate(rawReorder(c))}`;
  if (c.start_date > today()) return 'Starts ' + fmtDate(c.start_date);
  if (!c.user_id) return day + (isPaper(c) ? ', on paper' : ', not joined yet');
  if (!coachDone(rs).length) return day + ', kickstart due';
  const w = firstLast(rs, 'weight');
  if (!w.n) return day + ', not weighed yet';
  const change = w.n > 1 ? Number((w.last - w.first).toFixed(1)) : 0;
  if (!change) return `${day}, ${fmtNum(w.last)} kg`;
  return `${day}, ${Math.abs(change).toFixed(1)} kg ${change < 0 ? 'down' : 'up'}`;
}
export async function clientsView() {
  const [d, faces] = await Promise.all([loadCoach(), allFaces(), S.teamReady]);
  const group = await myGroup();
  const leader = group.leader;
  if (!leader) cl.scope = 'mine';
  // the whole team for the team leader; for a leader inside the team, the clients of the coaches under them
  const inScope = (c) => d.mine.has(c.id) || group.teamLeader || group.down.has(c.main_coach_id);
  const list = d.clients.filter((c) => (cl.scope === 'all' ? inScope(c) : d.mine.has(c.id)));
  const coaches = cl.scope === 'all' ? group.coaches : [];
  const coachOf = new Map(coaches.map((p) => [p.id, p.id === S.me.id ? 'You' : coachName(p.full_name)]));
  const items = list.map((c) => {
    const rs = d.reviews.filter((r) => r.client_id === c.id);
    const week = weekFor(c, d.ticks, d.posts, d.reviews);
    const score = week.days.reduce((n, x) => n + (x.ticks && x.meals ? 2 : x.ticks || x.meals ? 1 : 0), 0);
    const last = d.posts.find((p) => p.client_id === c.id)?.created_at || '';
    return { c, rs, week, score, last };
  }).sort((a, b) => a.score - b.score || a.last.localeCompare(b.last) || a.c.full_name.localeCompare(b.c.full_name));
  const stopped = items.filter((x) => x.c.status === 'paused' || x.c.status === 'done');
  const running = items.filter((x) => !stopped.includes(x));
  const after = running.filter((x) => x.c.status === 'lifestyle' || dayNumber(x.c) > 90);
  const main = running.filter((x) => !after.includes(x));
  const sub = (x, text) => (cl.scope === 'all' ? `${coachOf.get(x.c.main_coach_id) || 'Coach'} · ${text}` : text);
  const withBook = (x, text) => (bookRef(x.c) ? `${text} · ${bookRef(x.c)}` : text);
  const row = (x, text, right) => html`<a class="b-row linkrow" href="#/client/${x.c.id}" data-name="${`${x.c.full_name.toLowerCase()} ${bookSearch(x.c)}`}">${face(x.c, faces)}${two(x.c.full_name, sub(x, withBook(x, text)))}${right}</a>`;
  const section = (label, rows, render) => (rows.length ? html`<section class="stack-sm" data-section>${label}<div class="b-card">${rows.map(render)}</div></section>` : '');
  return { html: html`
    <h1 class="b-display">Your <em>clients</em>.</h1>
    ${leader ? html`<div class="seg" role="group" aria-label="Whose clients"><button type="button" data-act="clScope" data-s="mine" aria-pressed="${cl.scope === 'mine' ? 'true' : 'false'}">My clients</button><button type="button" data-act="clScope" data-s="all" aria-pressed="${cl.scope === 'all' ? 'true' : 'false'}">${group.teamLeader ? 'Whole team' : 'My group'}</button></div>` : ''}
    <div class="find"><input class="search" type="search" placeholder="Search by name or book page" data-on="clientSearch" value="${cl.q}" aria-label="Search clients" autocomplete="off"><a class="b-btn auto" href="#/clients/new" aria-label="Add client">+ Add</a></div>
    ${list.length ? '' : html`<div class="b-card pad"><p class="b-label"><b>No clients yet.</b></p><p class="b-sub">Tap + Add to add your first one and send them the invite.</p></div>`}
    <p class="b-sub" data-nomatch hidden role="status">No client with that name or book page.</p>
    ${section(html`<p class="list-head"><span>Least active first</span><span>Last 7 days</span></p>`, main, (x) => row(x, statusLine(x.c, x.rs), weekDots(x.week)))}
    ${main.length ? html`<p class="dot-key"><i class="full"></i>products and meals<i class="part"></i>only one of them</p>` : ''}
    ${section(html`<h2 class="lab">Lifestyle</h2>`, after, (x) => row(x, statusLine(x.c, x.rs), chev))}
    ${section(html`<h2 class="lab">Paused or finished</h2>`, stopped, (x) => row(x, x.c.status === 'paused' ? 'Paused' : 'Finished', chev))}`,
  opts: { tab: 'clients' }, after: () => inputs.clientSearch(document.querySelector('.search')) };
}
inputs.clientSearch = (el) => {
  if (!el) return; cl.q = el.value; const q = cl.q.trim().toLowerCase();
  let any = false;
  document.querySelectorAll('#main [data-section]').forEach((s) => {
    let here = false;
    s.querySelectorAll('[data-name]').forEach((r) => { r.hidden = !!q && !r.dataset.name.includes(q); if (!r.hidden) here = true; });
    s.hidden = !here; any = any || here;
  });
  const none = document.querySelector('[data-nomatch]');
  if (none) none.hidden = any || !q;
};
actions.clScope = (el) => { cl.scope = el.dataset.s; repaint(); };

// =================== ADD CLIENT ===================
let added = null;
window.addEventListener('hashchange', () => { if (location.hash !== '#/clients/new') added = null; });
const invitePanel = (c) => html`<p class="b-sub linkbox">${inviteLink(c)}</p>
  <div class="two invite-two"><button type="button" class="b-btn ghost" data-act="copy" data-text="${inviteLink(c)}">${icon('copy')} Copy</button>
  <a class="b-btn ghost" target="_blank" rel="noopener" href="${inviteWa(c)}">${icon('wa')} Send on WhatsApp</a></div>`;

const PLAN_PICKS = [['program', '90 days ageLOC® TRME®', 'Day counter, reviews and the full pack'], ['lifestyle', 'Lifestyle', 'Only the products you turn on, no day counter']];
const planPicks = (value, on) => html`<h2 class="lab">Plan</h2><fieldset class="picks"><legend class="vh">Plan</legend>${PLAN_PICKS.map(([k, title, sub]) => html`<label class="pick"><input type="radio" name="cplan" value="${k}" data-on="${on}" ${value === k ? raw('checked') : ''}>${two(title, sub)}</label>`)}</fieldset>`;
// the add form's switches: a new lifestyle client starts with LifePak and Marine Omega
const addSwitches = () => html`<div class="b-card" data-life hidden>${LIFE.map(([k, title, sub]) => html`<label class="b-row switch-row">${two(title, sub)}<input type="checkbox" role="switch" class="swbox" name="${k}" ${lifeOn({}, k) ? raw('checked') : ''}></label>`)}</div>`;
inputs.addPlan = (el) => { el.form.querySelector('[data-life]').hidden = el.value !== 'lifestyle'; };

// How the client keeps track: the app (with the paper book next to it), or the paper book only, with no login.
const TRACK_PICKS = [['app', 'App and the book', 'They log meals and weight in the app. You send the invite link.'], ['paper', 'Book only, no app', 'For clients without a smartphone. You keep the numbers from the book.']];
const trackPicks = () => html`<h2 class="lab">How they keep track</h2><fieldset class="picks"><legend class="vh">How they keep track</legend>${TRACK_PICKS.map(([k, title, sub]) => html`<label class="pick"><input type="radio" name="ctrack" value="${k}" ${k === 'app' ? raw('checked') : ''}>${two(title, sub)}</label>`)}</fieldset>
  <div class="two"><label class="field"><span>Book number (optional)</span><input name="book_no" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="3"></label><label class="field"><span>Page (optional)</span><input name="book_page" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="12"></label></div>`;
const sexField = (v = '') => html`<label class="field"><span>Sex</span><select name="sex"><option value="">Choose</option>${[['female', 'Female'], ['male', 'Male']].map(([k, l]) => html`<option value="${k}" ${v === k ? raw('selected') : ''}>${l}</option>`)}</select></label>`;
const field = (label, name, value = '', type = 'text', extra = '') => html`<label class="field"><span>${label}</span><input name="${name}" type="${type}" value="${value}" ${raw(extra)}></label>`;
const clientFields = (c = {}) => html`${field('Full name', 'full_name', c.full_name || '', 'text', 'autocomplete="off"')}
  ${field('Phone (WhatsApp)', 'phone', c.phone || '', 'tel', 'inputmode="tel" placeholder="0812…" autocomplete="off"')}
  ${sexField(c.sex)}
  ${field('Birth year', 'birth_year', c.birth_year ?? '', 'text', 'inputmode="numeric" placeholder="1985" autocomplete="off"')}
  ${field('Height, cm', 'height_cm', c.height_cm ?? '', 'text', 'inputmode="decimal" placeholder="165" autocomplete="off"')}
  ${field('Start date', 'start_date', c.start_date || today(), 'date')}`;
// -> the row to save, or null after showing what is wrong
function readClient(form) {
  const v = (n) => form.elements[n].value.trim();
  const fail = (m) => { formError(form, m); return null; };
  if (!v('full_name')) return fail('Enter the client\'s full name.');
  if (!v('start_date')) return fail('Choose a start date.');
  const year = parseNum(v('birth_year')); const height = parseNum(v('height_cm'));
  const maxYear = new Date().getFullYear() - 10;
  if (year !== null && !(year >= 1920 && year <= maxYear)) return fail(`Check the birth year. It should be between 1920 and ${maxYear}.`);
  if (height !== null && !(height >= 100 && height <= 230)) return fail('Check the height. It should be in cm, between 100 and 230.');
  formError(form, '');
  return { full_name: v('full_name'), phone: v('phone') || null, sex: v('sex') || null, birth_year: year === null ? null : Math.round(year), height_cm: height, start_date: v('start_date') };
}

export function newClientView() {
  if (added && isPaper(added)) {
    const c = added;
    return { html: html`<h1 class="b-display">${firstName(c.full_name)} is <em>added</em>.</h1>${lede('On paper only.', `Photograph ${firstName(c.full_name)}'s monitoring sheet, or type the first week from the book.`)}
      <a class="b-btn" href="#/client/${c.id}/book">Add from the book</a><a class="b-btn ghost" href="#/client/${c.id}">Open ${firstName(c.full_name)}'s page</a><button type="button" class="b-btn ghost" data-act="addAnother">Add another client</button>`, opts: { tab: 'clients' } };
  }
  if (added) {
    const c = added;
    return { html: html`<h1 class="b-display">${firstName(c.full_name)} is <em>added</em>.</h1>${lede('Now send the invite link.', 'They open it on their phone and create their own account.')}
      <div class="b-card pad stack-sm">${invitePanel(c)}</div><a class="b-btn" href="#/client/${c.id}">Open ${firstName(c.full_name)}'s page</a><button type="button" class="b-btn ghost" data-act="addAnother">Add another client</button>`, opts: { tab: 'clients' } };
  }
  return { html: html`${back('#/clients', 'Clients')}<h1 class="b-title">Add a <em>client</em></h1>
    <form class="stack" data-form="newclient" novalidate><div class="err" data-err role="alert" hidden></div>
      ${clientFields()}
      ${planPicks('program', 'addPlan')}
      ${addSwitches()}
      ${trackPicks()}
      <p class="b-sub">Main coach: ${S.me.full_name} (you)</p>
      <button class="b-btn" type="submit">Add client</button></form>`, opts: { tab: 'clients' } };
}
actions.addAnother = () => { added = null; reroute(); };
forms.newclient = async (form) => {
  const row = readClient(form);
  if (!row) return;
  if (!S.me.team_id) return formError(form, 'Your account is not in a team yet, so a client cannot be added. Ask your team leader.');
  const life = form.querySelector('[name=cplan]:checked').value === 'lifestyle';
  const paper = form.querySelector('[name=ctrack]:checked')?.value === 'paper';
  const no = form.elements.book_no.value.trim(); const pg = form.elements.book_page.value.trim();
  if (/[<>]/.test(no + pg)) return formError(form, 'Use only letters and numbers for the book and page.');
  const plan = { duo: false, reset: false, omega: false, cold_water: !life, ...(life ? { ...Object.fromEntries(LIFE.map(([k]) => [k, form.elements[k].checked])), next_reorder: addMonths(row.start_date, 1) } : {}),
    ...(paper ? { paper: true } : {}), ...(no ? { book_no: no } : {}), ...(pg ? { book_page: pg } : {}) };
  await busy(form.querySelector('[type=submit]'), async () => {
    added = await api.insertClient({ ...row, team_id: S.me.team_id, main_coach_id: S.me.id, status: life ? 'lifestyle' : 'active', plan });
    reroute();
  }, (m) => formError(form, 'Could not add the client: ' + m));
};

// =================== ONE CLIENT ===================
const TABS = [['week', 'This week'], ['numbers', 'Numbers'], ['reviews', 'Reviews'], ['setup', 'Setup']];
let page = null; // {c, reviews, helpers, coaches, posts, urls, by, pushOff, allMeals}
const tabHref = (c, tab) => `#/client/${c.id}${tab === 'week' ? '' : '/' + tab}`;
function segment(c, tabs, tab) {
  return html`<nav class="seg" aria-label="Sections">${tabs.map(([k, label]) => html`<a href="${tabHref(c, k)}" data-act="clTab" ${k === tab ? raw('aria-current="page"') : ''}>${label}</a>`)}</nav>`;
}
// replace, so Back goes to the list instead of walking through the sections
actions.clTab = (el) => { location.replace(el.getAttribute('href')); setTimeout(() => document.querySelector('.seg [aria-current]')?.focus({ preventScroll: true }), 60); };

function weightLine(reviews) {
  const w = firstLast(reviews, 'weight');
  if (w.n < 2) return w.n ? `, ${fmtNum(w.last)} kg` : '';
  const ch = Number((w.last - w.first).toFixed(1));
  return ch ? `, ${Math.abs(ch).toFixed(1)} kg ${ch < 0 ? 'down' : 'up'}` : ', same weight as the start';
}
const byDate = (rs) => [...rs].sort((a, b) => (a.review_date + a.created_at).localeCompare(b.review_date + b.created_at));
const nextPlanned = (rs) => byDate(rs).find((r) => r.status === 'planned');

const NUMBERS = [['weight', 'Weight, kg', 1], ['body_fat', 'Body fat, %', 1], ['fat_kg', 'Body fat, kg', 1], ['muscle', 'Muscle, %', 1], ['muscle_kg', 'Muscle, kg', 1], ['visceral', 'Visceral fat', 0], ['body_age', 'Body age', 0], ['navel', 'Waist, cm', 1]];
function changeTable(reviews) {
  const rows = NUMBERS.map(([f, label, d]) => ({ f, label, d, ...firstLast(reviews, f) })).filter((r) => r.n);
  if (!rows.length) return '';
  return html`<div class="b-card">${rows.map((r) => {
    const ch = r.n > 1 ? Number((r.last - r.first).toFixed(r.d)) : null;
    const worse = ch !== null && ch !== 0 && (r.f === 'muscle' || r.f === 'muscle_kg' ? ch < 0 : ch > 0);
    return html`<div class="b-row num-line"><span class="grow">${r.label}</span><span class="big b-num">${fmtNum(r.last, r.d)}</span><span class="delta chg ${worse ? 'bad' : ''}">${ch === null ? '' : fmtDelta(ch, r.d)}</span></div>`;
  })}</div><p class="b-sub note-line">The latest number, and the change since the first one.</p>`;
}

function mealThumb(p, label) {
  return html`<a class="mt" href="#/post/${p.id}" aria-label="${label}">${photoImg(page.urls[p.photo_path], label, 'mt-img')}<span>${label}</span></a>`;
}
function mealLabel(p) {
  const days = daysBetween(dateOfIso(p.created_at), today());
  const slot = p.kind === 'meal' ? (SLOT[p.slot] || 'Meal') : p.kind === 'weighin' ? 'Weigh-in' : 'Note';
  if (days <= 0) return slot;
  return `${days < 7 ? fmtDow(dateOfIso(p.created_at)) : fmtDate(dateOfIso(p.created_at))} ${slot.toLowerCase()}`;
}
function mealsBlock(c) {
  const list = page.allMeals ? page.posts : page.posts.slice(0, 4);
  if (!list.length) return html`<div class="b-card pad"><p class="b-sub">${c.user_id ? 'No meals yet.' : isPaper(c) ? `${firstName(c.full_name)} is on paper only, so meals are not in the app.` : 'Meals appear after the client joins.'}</p></div>`;
  return html`<div class="mt-grid">${list.map((p) => mealThumb(p, mealLabel(p)))}</div>
    ${page.posts.length > list.length ? html`<button type="button" class="b-btn ghost small" data-act="clMeals">Show earlier meals</button>` : ''}`;
}
actions.clMeals = () => { page.allMeals = true; repaint(); };

function lifeCard(c) {
  const day = dayNumber(c);
  if (c.status === 'lifestyle') return html`<a class="b-card b-row linkrow life-card" href="#/client/${c.id}/lifestyle">${two('Lifestyle plan', `Next reorder ${fmtDateY(rawReorder(c))}. Tap to change.`)}${chev}</a>`;
  if (day <= 85 || c.status !== 'active') return '';
  return html`<a class="b-card b-row linkrow life-card" href="#/client/${c.id}/lifestyle">${two(`${day > 90 ? 'Day 90 is done' : 'Day 90 is coming'}: start lifestyle plan`, 'Starts with LifePak and Marine Omega on a monthly repeat. More can be switched on in Setup.')}${chev}</a>`;
}

function weekTab(c) {
  const week = weekFor(c, page.ticks, page.posts, page.reviews);
  const agreed = byDate(coachDone(page.reviews)).filter((r) => r.note).pop();
  return html`${lifeCard(c)}${isPaper(c) ? bookLink(c) : ''}
    <div class="b-card pad">${weekGrid(week)}<p class="b-sub grid-note">Dark is a full day (all products, or 2 or more meals), pale is part of it.</p></div>
    ${mealsBlock(c)}
    ${agreed ? html`<a class="b-card pad agreed" href="#/client/${c.id}/review/${agreed.id}"><span class="b-sub block">You agreed on ${fmtDate(agreed.review_date)}</span><span class="agreed-text block">${agreed.note}</span></a>`
    : html`<div class="b-card pad"><p class="b-sub">What you agree on shows here after a review with a note.</p></div>`}`;
}

// The paper book is always one tap away: photograph or type the monitoring sheet.
const bookLink = (c) => html`<a class="b-card b-row linkrow book-link" href="#/client/${c.id}/book">${icon('camera')}${two('Update from the book', bookRef(c) ? `${bookRef(c)}. Photograph the sheet or type a week.` : 'Photograph the monitoring sheet or type a week.')}${chev}</a>`;
function numbersTab(c) {
  const table = changeTable(page.reviews);
  return html`${bookLink(c)}
    ${table || html`<div class="b-card pad"><p class="b-label"><b>No numbers yet.</b></p><p class="b-sub">They appear after the first review, or when you add the book.</p></div>`}
    <a class="b-btn ghost" href="#/client/${c.id}/sheet">13-week sheet</a>
    <a class="b-btn ghost" href="#/client/${c.id}/compare">Photos side by side</a>`;
}

function reviewsTab(c) {
  const rs = byDate(page.reviews);
  const day = dayNumber(c);
  const closed = rs.some((r) => r.kind === 'close' && r.status === 'done');
  const left = 90 - day + 1;
  // someone on lifestyle (also paused or finished) who has no close review never sees the day 90 row
  const showClose = !(c.status === 'lifestyle' || (c.plan || {}).next_reorder) || rs.some((r) => r.kind === 'close');
  return html`${lifeCard(c)}
    ${rs.length || showClose ? html`<div class="b-card">${rs.map((r) => {
    const label = reviewLabel(c, r, rs);
    const href = `#/client/${c.id}/review/${r.id}`;
    if (r.status === 'done') return html`<a class="b-row linkrow" href="${href}">${two(label, `${fmtDate(r.review_date)}, done`)}${chev}</a>`;
    const late = r.review_date < today();
    return html`<div class="b-row"><a class="row-link" href="${href}" aria-label="Start ${label}">${two(label, `${late ? 'Overdue since ' : ''}${weekday(r.review_date)} ${fmtDate(r.review_date)}`)}</a>
      <button type="button" class="b-btn ghost small auto" data-act="revMove" data-id="${r.id}" aria-label="Move ${label}">Move</button></div>`;
  })}
      ${showClose ? html`<div class="b-row">${two('Day 90 close', fmtDateY(addDays(c.start_date, 89)))}${chip(closed ? 'Done' : day > 90 ? 'Reached' : plural(left, 'day'), closed ? 'teal' : 'fill')}</div>` : ''}</div>` : ''}
    ${rs.length ? '' : html`<p class="b-sub note-line">No reviews yet. Start with the kickstart.</p>`}
    <button type="button" class="b-btn ghost" data-act="revAdd">+ Add a review</button>
    <a class="b-btn ghost" href="#/client/${c.id}/challenge">Nu Skin challenge pack</a>`;
}

const PLAN = [['duo', 'Ultimate Duo', 'R2 Day, R2 Night, Y-Span'], ['reset', 'RESET', '2 softgels at noon'], ['omega', 'Marine Omega', 'With breakfast'], ['cold_water', 'Cold water reminder', 'Shows "Cold water only" on their Today']];
function setupTab(c) {
  const p = c.plan || {}; const name = firstName(c.full_name);
  const stopped = c.status === 'paused' || c.status === 'done';
  const life = planMode(c) === 'lifestyle' || isLifestyle(c) || (stopped && !!p.next_reorder);
  const sw = ([key, title, sub]) => {
    const on = key.startsWith('life_') ? lifeOn(c, key) : !!p[key];
    return html`<button type="button" class="b-row switch-row" data-act="planToggle" data-key="${key}" role="switch" aria-checked="${on ? 'true' : 'false'}">${two(title, sub)}<span class="sw ${on ? 'on' : ''}"><i></i></span></button>`;
  };
  const n = checklistCount(c);
  const who = (id) => (id === S.me.id ? 'You' : coachName(page.by[id]?.full_name));
  const reminders = !c.user_id ? '' : page.pushOff === null
    ? html`<div class="b-row">${two('Reminders on their phone', 'Could not check this. Reload to try again.')}</div>`
    : page.pushOff.has(c.id)
      ? html`<div class="b-row">${two('Reminders on their phone', 'Off, ask them to turn them on')}${askPush(c)}</div>`
      : html`<div class="b-row">${two('Reminders on their phone', 'Your replies and meal reminders reach them')}${chip('On', 'teal')}</div>`;
  return html`
    ${c.user_id ? '' : isPaper(c) ? html`<div class="b-card pad stack-sm"><p class="b-label"><b>On paper only</b></p><p class="b-sub">${name} has no app login. You keep ${possessive(c)} numbers from the book under Numbers. If ${name} wants the app later, switch paper only off to get the invite link.</p></div>`
    : html`<div class="b-card pad stack-sm"><p class="b-label"><b>Has not joined yet</b></p><p class="b-sub">Send ${name} this link. It opens the app and creates their account. No smartphone? Switch on paper only below.</p>
      ${c.invite_token ? invitePanel(c) : ''}<button type="button" class="b-btn ghost small" data-act="newInvite">Make a new link</button></div>`}
    ${stopped ? '' : planPicks(life ? 'lifestyle' : 'program', 'clPlan')}
    <div class="b-card">${life ? [...LIFE, PLAN[3]].map(sw) : html`<div class="b-row">${two('ageLOC® TRME® pack', 'Always on')}${chip('On', 'teal')}</div>${PLAN.map(sw)}`}</div>
    ${stopped ? '' : html`<p class="b-sub note-line">${n ? `${name} sees ${plural(n, 'item')} a day on Today.` : `${name} sees no products on Today, just meals and weight.`}</p>`}
    <div class="b-card">
      <div class="b-row">${avatar(page.by[c.main_coach_id] || 'Coach')}${two(c.main_coach_id === S.me.id ? 'You coach ' + name : who(c.main_coach_id) + ' coaches ' + name, 'Main coach')}</div>
      ${page.helpers.map((h) => html`<div class="b-row">${avatar(page.by[h.coach_id] || 'Coach')}${two(h.coach_id === S.me.id ? 'You co-coach' : who(h.coach_id) + ' co-coaches', 'Sees everything you see here')}<button type="button" class="b-btn ghost small auto" data-act="rmHelper" data-coach="${h.coach_id}" aria-label="Remove ${who(h.coach_id)} as co-coach">Remove</button></div>`)}
      <button type="button" class="b-row linkrow" data-act="helperAdd">${two('Add a co-coach', 'To coach together, for when you are away, or for a new coach to learn by watching')}${chev}</button>
      ${reminders}
      ${c.user_id ? html`<button type="button" class="b-row linkrow" data-act="pwOpen">${two('New password', 'They forgot it, or lost their phone')}${chev}</button>` : ''}
    </div>
    <h2 class="lab">Paper book and privacy</h2>
    <div class="b-card">
      <button type="button" class="b-row linkrow" data-act="clBookRef">${two('Book and page', bookRef(c) || 'Not set yet')}${chev}</button>
      ${c.user_id ? '' : sw(['paper', 'Paper only', 'No app login for this client. You keep the numbers from the book.'])}
      ${sw(['photos_leader', 'Leaders above you may see body photos', 'Only switch this on after the client agreed. Numbers and meals are always shared with your leaders.'])}</div>
    <h2 class="lab">Details</h2>
    <div class="b-card"><button type="button" class="b-row linkrow" data-act="editOpen">${two('Name, phone, height, birth year, start date', [c.phone || 'No phone', c.height_cm ? fmtNum(c.height_cm, 0) + ' cm' : '', c.birth_year || '', 'start ' + fmtDateY(c.start_date)].filter(Boolean).join(' · '))}${chev}</button>
      ${c.consent_at ? html`<div class="b-row">${two('Joined the app', 'On ' + fmtDate(dateOfIso(c.consent_at)))}</div>` : ''}</div>
    <div class="two">${stopped
    ? html`<button type="button" class="b-btn ghost" data-act="clStatus" data-to="resume">Resume ${name}</button>`
    : html`<button type="button" class="b-btn ghost" data-act="clStatus" data-to="paused">Pause</button><button type="button" class="b-btn ghost" data-act="clStatus" data-to="done">Finish</button>`}</div>`;
}
function askPush(c) {
  const href = waLink(c.phone, `Hi ${firstName(c.full_name)}, could you turn on reminders in the app? Tap your photo at the top right, then switch Notifications on. Then my replies reach you.`);
  return href ? html`<a class="b-btn ghost small auto" href="${href}" target="_blank" rel="noopener">Ask</a>` : html`<button type="button" class="b-btn ghost small auto" data-act="noPhone">Ask</button>`;
}

// A coach's own record that they share with their team leader: meals and numbers, nothing else.
function sharedPage(c, tab) {
  const name = firstName(c.full_name);
  const numbers = tab === 'numbers';
  const week = weekFor({ ...c, plan: { ...(c.plan || {}), mode: 'free' } }, [], page.posts, page.reviews);
  const readings = byDate(doneReviews(page.reviews)).reverse();
  return html`${back('#/team', 'Team')}
    <div class="profile-head">${avatar(page.by[c.user_id] || c.full_name, 'lg')}<div><h1 class="b-title">${c.full_name}</h1><p class="b-sub">Shares meals and numbers with you. You can look, not change.</p></div></div>
    ${segment(c, [['week', 'This week'], ['numbers', 'Numbers']], numbers ? 'numbers' : 'week')}
    ${numbers ? html`${changeTable(page.reviews) || html`<div class="b-card pad"><p class="b-sub">${name} has no numbers yet.</p></div>`}
      ${readings.length ? html`<h2 class="lab">Readings</h2><div class="b-card">${readings.map((r) => html`<div class="b-row">${two(fmtDateY(r.review_date), r.kind === 'self' ? 'At home' : 'Coach review')}<span class="b-num">${[num(r.weight) !== null ? fmtNum(r.weight) + ' kg' : '', num(r.navel) !== null ? 'waist ' + fmtNum(r.navel) + ' cm' : ''].filter(Boolean).join(', ') || '-'}</span></div>`)}</div>` : ''}`
    : html`<div class="b-card pad">${weekGrid(week)}</div>
      ${mealsBlock(c)}
      <p class="b-sub note-line">Tap a meal to send a sticker or write a line.</p>`}`;
}

export async function clientView({ id, tab = 'week' }) {
  const c = await api.getClient(id);
  if (!c) throw new Error('This client was not found, or you do not have access.');
  if (c.is_self && c.user_id === S.me.id) { location.replace('#/me'); return { html: '', opts: { tab: 'me' } }; }
  const shared = !!c.is_self;
  const [reviews, posts, helpers, ticks, coaches] = await Promise.all([
    api.getReviews(id), api.getPosts(id, 24), shared ? [] : api.getHelpers([id]), shared ? [] : api.getTicks([id], addDays(today(), -6)),
    S.me.team_id ? api.getTeamCoaches(S.me.team_id).catch((e) => { console.warn(e); return []; }) : [],
  ]);
  let people = [];
  try {
    people = await api.getProfiles([c.user_id, c.main_coach_id, ...helpers.map((h) => h.coach_id)].filter(Boolean));
    await api.faceUrls([...people, ...coaches]);
  } catch (e) { console.warn(e); }
  const by = Object.fromEntries([...coaches, ...people].map((p) => [p.id, p]));
  let urls = {};
  try { urls = await api.signedUrls(posts.map((p) => p.photo_path)); } catch (e) { toast(errMsg(e), 'error'); }
  let pushOff = null;
  if (tab === 'setup' && !shared) {
    try { pushOff = new Set(await api.clientsWithoutPush()); } catch (e) { toast('Could not check their reminders: ' + errMsg(e), 'error'); }
  }
  page = { c, reviews, posts, helpers, ticks, coaches, by, urls, pushOff, allMeals: page?.c.id === id ? page.allMeals : false };
  if (shared) return { html: sharedPage(c, tab), opts: { tab: 'team' } };

  const day = dayNumber(c);
  const planned = nextPlanned(reviews);
  const startId = planned && planned.review_date <= addDays(today(), 3) ? planned.id : 'new';
  const wa = waLink(c.phone, `Hi ${firstName(c.full_name)}, `);
  const where = c.status === 'paused' ? 'Paused' : c.status === 'done' ? 'Finished' : planMode(c) === 'lifestyle' ? 'Lifestyle' : day > 90 ? 'Day ' + day : `Day ${day} of 90`;
  return { html: html`
    ${back('#/clients', 'Clients')}
    <div class="profile-head">${avatar(by[c.user_id] ? { full_name: c.full_name, avatar_path: by[c.user_id].avatar_path } : c.full_name, 'lg')}<div><h1 class="b-title">${c.full_name}</h1><p class="b-sub">${where}${weightLine(reviews)}${bookRef(c) ? ' · ' + bookRef(c) : ''}${isPaper(c) ? ' · on paper' : ''}</p></div></div>
    <div class="two">${wa ? html`<a class="b-btn ghost" href="${wa}" target="_blank" rel="noopener">WhatsApp</a>` : html`<button type="button" class="b-btn ghost" data-act="noPhone">WhatsApp</button>`}
      <a class="b-btn" href="#/client/${c.id}/review/${startId}">Start review</a></div>
    ${!c.user_id && !isPaper(c) && tab !== 'setup' ? html`<div class="warn-card"><span class="grow">${firstName(c.full_name)} has not opened the invite yet.</span><a class="b-btn ghost small auto" href="${inviteWa(c)}" target="_blank" rel="noopener">Send again</a></div>` : ''}
    ${segment(c, TABS, tab)}
    ${{ week: weekTab, numbers: numbersTab, reviews: reviewsTab, setup: setupTab }[tab](c)}`, opts: { tab: 'clients' } };
}

// ---------- reviews: move, cancel, add ----------
const sheetErr = (el, m) => formError(el.closest('.sheet-panel').querySelector('form'), m);
actions.revMove = (el) => {
  const r = page.reviews.find((x) => x.id === el.dataset.id);
  const label = reviewLabel(page.c, r, page.reviews);
  sheet(html`<h2 class="sheet-title">Move <em>${label}</em></h2>
    <form class="stack-sm" data-form="revmove" data-id="${r.id}" novalidate><div class="err" data-err role="alert" hidden></div>
      <label class="field"><span>New date</span><input type="date" name="date" value="${r.review_date}"></label>
      <button class="b-btn" type="submit">Move review</button></form>
    <button type="button" class="b-btn ghost danger-text" data-act="revCancel" data-id="${r.id}">Cancel this review</button>
    <button type="button" class="b-btn ghost" data-act="sheetClose">Close</button>`);
};
forms.revmove = async (form) => {
  const date = form.elements.date.value;
  if (!date) return formError(form, 'Choose a date for the review.');
  await busy(form.querySelector('[type=submit]'), async () => {
    await api.moveReview(form.dataset.id, date);
    toast(`Review moved to ${weekday(date)} ${fmtDate(date)}`); repaint();
  }, (m) => formError(form, 'Could not move the review: ' + m));
};
actions.revCancel = async (el) => {
  const r = page.reviews.find((x) => x.id === el.dataset.id);
  if (!await confirmSheet({ title: 'Cancel this review?', text: `${reviewLabel(page.c, r, page.reviews)} on ${fmtDate(r.review_date)} is removed from the plan.`, yes: 'Cancel review', no: 'Keep it', danger: true })) return;
  const { warning } = await api.deleteReview(r.id);
  toast(warning || 'Review cancelled', warning ? 'error' : 'ok'); repaint();
};
actions.revAdd = () => {
  const rs = byDate(page.reviews);
  const last = rs.length ? rs[rs.length - 1].review_date : today();
  sheet(html`<h2 class="sheet-title">Add a <em>review</em></h2>
    <form class="stack-sm" data-form="revadd" novalidate><div class="err" data-err role="alert" hidden></div>
      <label class="field"><span>Date</span><input type="date" name="date" value="${addDays(last < today() ? today() : last, 14)}"></label>
      <button class="b-btn" type="submit">Add review</button></form>
    <button type="button" class="b-btn ghost" data-act="sheetClose">Close</button>`);
};
forms.revadd = async (form) => {
  const date = form.elements.date.value;
  if (!date) return formError(form, 'Choose a date for the review.');
  await busy(form.querySelector('[type=submit]'), async () => {
    await api.saveReview(null, { client_id: page.c.id, kind: autoKind(page.c, page.reviews), status: 'planned', review_date: date, created_by: S.me.id });
    toast('Review planned for ' + fmtDate(date)); repaint();
  }, (m) => formError(form, 'Could not add the review: ' + m));
};

// ---------- setup ----------
actions.planToggle = async (el) => {
  const key = el.dataset.key;
  const on = key.startsWith('life_') ? lifeOn(page.c, key) : !!(page.c.plan || {})[key];
  await busy(el, async () => { await api.mergePlan(page.c.id, { [key]: !on }); repaint(); },
    (m) => toast('That switch was not saved: ' + m, 'error'));
};
// Plan choice: lifestyle saves at once, 90 days first asks which day it is
const planRadio = (v) => document.querySelector(`[name=cplan][value=${v}]`);
inputs.clPlan = async (el) => {
  const c = page.c;
  if (el.value === 'program') return ask90(c);
  await busy(el.closest('fieldset'), async () => {
    const next = (c.plan || {}).next_reorder;
    await api.mergePlan(c.id, { ...lifePlan(c), next_reorder: next >= today() ? next : addMonths(today(), 1) }, { status: 'lifestyle' });
    toast('Lifestyle plan started'); repaint();
  }, (m) => { planRadio('program').checked = true; toast('The plan was not changed: ' + m, 'error'); });
};
function ask90(c) {
  const day = dayNumber(c), later = c.start_date > today();
  const keep = !later && day <= 90 && c.start_date !== today();
  // a start date still ahead is kept, so there is nothing to choose between
  sheet(html`<h2 class="sheet-title">90 days for <em>${firstName(c.full_name)}</em></h2><div class="err" data-err role="alert" hidden></div>
    <button type="button" class="b-btn" data-act="to90" data-from="${later ? 'keep' : 'today'}">${later ? `Start on ${fmtDate(c.start_date)}, day 1` : 'Start today, day 1'}</button>
    ${keep ? html`<button type="button" class="b-btn ghost" data-act="to90" data-from="keep">Continue from ${fmtDate(c.start_date)}, day ${day}</button>` : ''}
    <button type="button" class="b-btn ghost" data-act="sheetClose">Cancel</button>`,
  { onClose: () => { const r = planRadio('lifestyle'); if (r) r.checked = true; } });
}
actions.to90 = async (el) => {
  await busy(el, async () => {
    await api.mergePlan(page.c.id, { next_reorder: null }, { status: 'active', ...(el.dataset.from === 'today' ? { start_date: today() } : {}) });
    toast('90 days plan is on'); repaint();
  }, (m) => { const box = el.closest('.sheet-panel').querySelector('[data-err]'); box.textContent = 'The plan was not changed: ' + m; box.hidden = false; });
};
actions.helperAdd = () => {
  const addable = page.coaches.filter((p) => p.id !== page.c.main_coach_id && !page.helpers.some((h) => h.coach_id === p.id));
  sheet(html`<h2 class="sheet-title">Add a <em>helper</em></h2>
    ${addable.length ? html`<form class="stack-sm" data-form="helper" novalidate><div class="err" data-err role="alert" hidden></div>
      <label class="field"><span>Coach</span><select name="coach">${addable.map((p) => html`<option value="${p.id}">${p.full_name}</option>`)}</select></label>
      <button class="b-btn" type="submit">Add helper</button></form>` : html`<p class="b-lede">There are no other coaches in your team to add.</p>`}
    <button type="button" class="b-btn ghost" data-act="sheetClose">Close</button>`);
};
forms.helper = async (form) => {
  await busy(form.querySelector('[type=submit]'), async () => {
    await api.addHelper(page.c.id, form.elements.coach.value); toast('Helper added'); repaint();
  }, (m) => formError(form, 'Could not add the helper: ' + m));
};
actions.rmHelper = async (el) => {
  const coach = el.dataset.coach;
  if (!await confirmSheet({ title: 'Remove this helper?', text: `They will no longer see ${firstName(page.c.full_name)}.`, yes: 'Remove', no: 'Keep' })) return;
  await api.removeHelper(page.c.id, coach); toast('Helper removed'); repaint();
};
actions.newInvite = async (el) => {
  await busy(el, async () => {
    await api.accountAuthed({ action: 'new_invite', client_id: page.c.id });
    api.invalidate(); toast('New invite link ready'); repaint();
  }, (m) => toast('Could not make a new link: ' + m, 'error'));
};
actions.pwOpen = () => {
  sheet(html`<h2 class="sheet-title">New <em>password</em></h2>
    <p class="b-lede">Set one for ${firstName(page.c.full_name)}, then tell them.</p>
    <form class="stack-sm" data-form="newpw" novalidate><div class="err" data-err role="alert" hidden></div>
      <label class="field"><span>New password (8 characters or more)</span><input name="pw" type="text" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <button class="b-btn" type="submit">Set password</button></form>
    <button type="button" class="b-btn ghost" data-act="sheetClose">Close</button>`);
};
forms.newpw = async (form) => {
  const pw = form.elements.pw.value.trim();
  if (pw.length < 8) return formError(form, 'Choose a password with at least 8 characters.');
  formError(form, '');
  const close = form.closest('.sheet-panel').querySelector('[data-act="sheetClose"]');
  await busy(form.querySelector('[type=submit]'), async () => {
    await api.accountAuthed({ action: 'set_password', user_id: page.c.user_id, password: pw });
    close.click(); toast('Password changed. Tell the client the new password.');
  }, (m) => sheetErr(form, 'The password was not changed: ' + m));
};
actions.clBookRef = () => bookRefSheet(page.c, () => repaint());
const possessive = (c) => (c.sex === 'male' ? 'his' : c.sex === 'female' ? 'her' : 'their');
actions.editOpen = () => {
  sheet(html`<h2 class="sheet-title">Client <em>details</em></h2>
    <form class="stack-sm" data-form="editclient" novalidate><div class="err" data-err role="alert" hidden></div>
      ${clientFields(page.c)}
      <button class="b-btn" type="submit">Save</button></form>
    <button type="button" class="b-btn ghost" data-act="sheetClose">Close</button>`);
};
forms.editclient = async (form) => {
  const row = readClient(form);
  if (!row) return;
  await busy(form.querySelector('[type=submit]'), async () => {
    await api.updateClient(page.c.id, row); toast('Saved'); repaint();
  }, (m) => formError(form, 'Could not save: ' + m));
};
const STATUS_ASK = {
  paused: { title: 'Pause this client?', text: 'They leave your Needs you list until you resume them. Nothing is deleted.', yes: 'Pause' },
  done: { title: 'Finish this client?', text: 'They leave your Needs you list. Nothing is deleted, and you can resume them later.', yes: 'Finish' },
};
actions.clStatus = async (el) => {
  const c = page.c; let to = el.dataset.to;
  if (to === 'resume') to = (c.plan || {}).next_reorder ? 'lifestyle' : 'active';
  else if (!await confirmSheet({ ...STATUS_ASK[to], no: 'Keep as is' })) return;
  await api.updateClient(c.id, { status: to });
  toast(to === 'paused' ? 'Paused' : to === 'done' ? 'Finished' : 'Back on'); repaint();
};

// The old daily plan address: the switches now live under Setup.
export async function planView({ id }) {
  coachable(await api.getClient(id));
  return clientView({ id, tab: 'setup' });
}

// =================== MONITORING SHEET ===================
export async function sheetView({ id }) {
  const c = coachable(await api.getClient(id));
  const reviews = await api.getReviews(id);
  let coach = S.me.id === c.main_coach_id ? S.me.full_name : '';
  if (!coach) { try { coach = (await api.getProfiles([c.main_coach_id]))[0]?.full_name || ''; } catch (e) { console.warn(e); } }
  const age = c.birth_year ? new Date().getFullYear() - c.birth_year : null;
  return { html: html`${back('#/client/' + c.id + '/numbers', c.full_name)}
    <div class="sheet-head"><h1 class="b-title"><em>Monitoring</em> sheet</h1>
      <p class="b-sub">${c.full_name}${bookRef(c) ? ' · ' + bookRef(c) : ''}${c.height_cm ? ' · ' + fmtNum(c.height_cm, 0) + ' cm' : ''}${age ? ' · ' + age + ' years' : ''} · Coach ${coach || '-'} · Start ${fmtDateY(c.start_date)}</p></div>
    ${sheetTable(buildSheet(c, reviews))}
    <p class="b-sub">Columns are weeks since the start (0 to 12). If there are several entries in a week, the latest is shown. Muscle kg and body fat kg are calculated.</p>
    <div class="two no-print"><a class="b-btn" href="#/client/${c.id}/book">Update from the book</a><button type="button" class="b-btn ghost" data-act="print">${icon('print')} Print</button></div>`, opts: { tab: 'clients', wide: true } };
}
actions.print = () => window.print();
