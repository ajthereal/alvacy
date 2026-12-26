/* shared.js - pieces used by both the customer and the coach side: the meal thread (plate check, stickers,
   comments, fix), the post page, the 13-week sheet table, signed photo helpers.
   photoImg(url, alt, cls, path)           -> <img> or a "No photo" box. With a storage path and no url yet: an empty
                                              box of the same size that shell.hydrate() fills after the page is up
   loadPeople(userIds) -> {id: profile}    with faces ready for avatar()
   mealThread(post, {client, comments, reactions, people, reply = true, fix = true}) -> html
       plate block, stickers, comments, reply box and "Wrong photo or meal?" for one post. comments / reactions may
       hold other posts too. Works on any page: every action reroutes in place.
   stickerRow(post, reactions, {people}) -> html   coach side: five send buttons; the post's owner: what was sent
   stickerBadge(reactions, post, size) -> html     the newest sticker on a post, for a photo corner ('' if none)
   replyCount(comments, postId) -> number
   plateBar(plate, {compact}) -> html      runPlate(postId) plateJobs
   sheetTable(rows)                        SLOT {breakfast: 'Breakfast', ...}
   REACTIONS / reactionLabel(kind)         the five sticker kinds plus the old heart / like / fire (read only)
   postView({id})                          route #/post/:id */
import { html, raw, esc, busy, toast, fmtTime, fmtDate, dateOfIso, fmtNum, fmtDelta, coachName, resizeImage, errMsg } from './util.js?v=4';
import * as api from './api.js?v=4';
import { S, actions, inputs, forms, isCoach, back, avatar, reroute, navigate, confirmSheet, setDirty } from './shell.js?v=4';
import { STICKERS, sticker } from './art.js?v=4';

export const REACTIONS = [...STICKERS, { kind: 'heart', label: 'Heart', old: true }, { kind: 'like', label: 'Like', old: true }, { kind: 'fire', label: 'Fire', old: true }];
export const reactionLabel = (kind) => REACTIONS.find((r) => r.kind === kind)?.label || 'Reaction';
export const SLOT = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };

export function photoImg(url, alt = '', cls = '', path = '') {
  const src = url || api.photoUrl(path);
  if (src) return html`<img class="${cls}" src="${src}" alt="${alt}" loading="lazy" ${path ? raw(`data-photo="${esc(path)}"`) : ''}>`;
  return path ? html`<div class="noimg wait ${cls}" data-photo="${path}" data-alt="${alt}"></div>` : html`<div class="noimg ${cls}">No photo</div>`;
}
export async function loadPeople(userIds) {
  const map = {};
  try {
    const list = await api.getProfiles([...new Set(userIds.filter(Boolean))]);
    list.forEach((p) => { map[p.id] = p; });
  } catch (e) { console.warn(e); }
  return map;
}
const repaint = () => { S.keepScroll = true; reroute(); };

// ---------- Plate check (AI) ----------
export function plateBar(plate, { compact = false } = {}) {
  const p = Number(plate.protein) || 0, v = Number(plate.veg) || 0, c = Number(plate.carbs) || 0;
  return html`<div class="plate ${compact ? 'compact' : ''}"><div class="plate-bar" role="img" aria-label="${p}% protein, ${v}% greens, ${c}% carbs"><i class="p" style="width:${p}%"></i><i class="v" style="width:${v}%"></i><i class="c" style="width:${c}%"></i></div>
    <div class="plate-legend"><span><b class="dot-p"></b>Protein ${p}%</span><span><b class="dot-v"></b>Greens ${v}%</span><span><b class="dot-c"></b>Carbs ${c}%</span></div>
    ${!compact ? html`<p class="plate-tip"><span class="plate-by">App's guess</span> ${plate.tip || 'Aim for half protein, then greens, then carbs.'}</p>` : ''}</div>`;
}
export const plateJobs = new Map(); // post_id -> {state: 'running' | 'failed', reason}
const SHOWS_PLATES = /^\/(post\/[^/]+|meals|today|me|me\/meals)$/;
export function runPlate(postId) {
  plateJobs.set(postId, { state: 'running' });
  return api.ai({ action: 'plate', post_id: postId }).then(() => { plateJobs.delete(postId); })
    .catch((e) => { console.warn('Plate check failed:', e); plateJobs.set(postId, { state: 'failed', reason: errMsg(e) }); })
    .finally(() => { api.invalidate(); if (SHOWS_PLATES.test(S.route)) repaint(); });
}
actions.plateRetry = (el) => { runPlate(el.dataset.post); repaint(); };
function plateBlock(post) {
  if (post.plate) return plateBar(post.plate);
  if (post.kind !== 'meal' || !post.photo_path) return '';
  if (!plateJobs.has(post.id)) runPlate(post.id); // older posts get checked once when opened
  const job = plateJobs.get(post.id);
  return job?.state === 'failed'
    ? html`<p class="b-sub plate-note">The app could not check this plate: ${job.reason} <button type="button" class="linkbtn" data-act="plateRetry" data-post="${post.id}">Try again</button></p>`
    : html`<p class="b-sub plate-note"><span class="spin sm"></span> The app is checking the plate...</p>`;
}

// ---------- Stickers ----------
const owns = (post) => post.author_id === S.me.id || (S.client && S.client.id === post.client_id);
const who = (uid, client, people) => (uid === S.me.id ? 'You' : uid === client?.user_id ? client.full_name : coachName(people?.[uid]?.full_name));
export function stickerBadge(reactions, post, size = 58) {
  const r = reactions.filter((x) => x.post_id === post.id && STICKERS.some((s) => s.kind === x.kind)).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))).pop();
  return r ? html`<span class="stk-badge">${sticker(r.kind, size, 8)}</span>` : '';
}
export function stickerRow(post, reactions, { people = {}, client = null } = {}) {
  const rs = reactions.filter((r) => r.post_id === post.id);
  const send = isCoach() && !owns(post);
  const old = rs.filter((r) => REACTIONS.find((x) => x.kind === r.kind)?.old);
  const sent = send ? [] : rs.filter((r) => !old.includes(r));
  return html`
    ${send ? html`<div class="stk-row" role="group" aria-label="Send a sticker">${STICKERS.map((s) => {
      const mine = rs.find((x) => x.kind === s.kind && x.author_id === S.me.id);
      return html`<button type="button" class="stk-btn ${mine ? 'on' : ''}" data-act="react" data-post="${post.id}" data-client="${post.client_id}" data-kind="${s.kind}" data-mine="${mine?.id || ''}" aria-pressed="${mine ? 'true' : 'false'}">${sticker(s.kind, 42)}<span>${s.label}</span></button>`;
    })}</div>` : ''}
    ${sent.length ? html`<ul class="stk-sent">${sent.map((r) => html`<li>${sticker(r.kind, 46)}<span><b>${reactionLabel(r.kind)}</b><span class="b-sub">${who(r.author_id, client, people)}</span></span></li>`)}</ul>` : ''}
    ${old.length ? html`<p class="chips">${old.map((r) => html`<span class="b-chip sm fill">${reactionLabel(r.kind)}, ${who(r.author_id, client, people)}</span>`)}</p>` : ''}`;
}
actions.react = async (el) => {
  await busy(el, async () => {
    const d = el.dataset;
    if (d.mine) await api.removeReaction(d.mine);
    else { await api.addReaction({ client_id: d.client, post_id: d.post, author_id: S.me.id, kind: d.kind }); api.notifyBg({ type: 'reaction', client_id: d.client, target_id: d.post }); }
    repaint();
  });
};

// ---------- The thread under a meal ----------
export const replyCount = (comments, postId) => comments.filter((c) => c.post_id === postId).length;
const drafts = new Map(); // post_id -> unsent reply text (survives repaints)
const seen = new Map();   // post_id -> the post as last rendered, for the fix actions
let fixing = null;        // {id, error, blob} while "Wrong photo or meal?" is open

export function mealThread(post, { client = null, comments = [], reactions = [], people = {}, reply = true, fix = true } = {}) {
  seen.set(post.id, post);
  const cs = comments.filter((c) => c.post_id === post.id);
  const owner = owns(post);
  const coach = owner ? people[client?.main_coach_id] : null;
  const prompt = !owner ? 'Write a reply' : isCoach() ? 'Add a note' : `Reply to ${coach ? coachName(coach.full_name) : 'your coach'}`;
  return html`<div class="meal-thread">
    ${plateBlock(post)}
    ${stickerRow(post, reactions, { people, client })}
    ${cs.length ? html`<div class="thread">${cs.map((c) => {
      const mine = c.author_id === S.me.id;
      return html`<div class="msg ${mine ? 'mine' : ''}">${mine ? '' : avatar(people[c.author_id] || who(c.author_id, client, people), 'sm')}<div class="bubble"><span class="who">${who(c.author_id, client, people)}, ${dateOfIso(c.created_at) === dateOfIso(new Date().toISOString()) ? fmtTime(c.created_at) : fmtDate(dateOfIso(c.created_at))}</span>${c.body}</div></div>`;
    })}</div>` : ''}
    ${reply ? html`<form class="reply" data-form="comment" data-post="${post.id}" data-client="${post.client_id}">
      <input name="body" value="${drafts.get(post.id) || ''}" placeholder="${prompt}" aria-label="${prompt}" data-on="replyDraft" data-post="${post.id}" autocomplete="off" enterkeyhint="send">
      <button class="b-btn" type="submit">Send</button></form>` : ''}
    ${fix && post.author_id === S.me.id && post.kind === 'meal' ? fixBlock(post) : ''}</div>`;
}
inputs.replyDraft = (el) => {
  const id = el.dataset.post;
  if (el.value) drafts.set(id, el.value); else drafts.delete(id);
  setDirty('reply:' + id, !!el.value);
};
forms.comment = async (form) => {
  const body = form.body.value.trim();
  if (!body) return toast('Write something first.', 'error');
  await busy(form.querySelector('[type=submit]'), async () => {
    await api.addComment({ client_id: form.dataset.client, post_id: form.dataset.post, author_id: S.me.id, body });
    drafts.delete(form.dataset.post); setDirty('reply:' + form.dataset.post, false);
    api.notifyBg({ type: 'comment', client_id: form.dataset.client, target_id: form.dataset.post });
    repaint();
  }, (m) => toast('Your message was not sent: ' + m + ' It is still in the box.', 'error'));
};

// ---------- Wrong photo or meal? ----------
function fixBlock(post) {
  const on = fixing?.id === post.id;
  return html`<button type="button" class="fix-toggle" data-act="fixToggle" data-post="${post.id}" aria-expanded="${on ? 'true' : 'false'}">Wrong photo or meal?</button>
    ${on ? html`<div class="stack-sm">
      ${fixing.error ? html`<div class="err" role="alert">${fixing.error}</div>${fixing.blob ? html`<button type="button" class="b-btn" data-act="fixRetry" data-post="${post.id}">Try the upload again</button>` : ''}` : ''}
      <div class="seg" role="group" aria-label="Which meal">${Object.entries(SLOT).map(([k, label]) => html`<button type="button" data-act="fixSlot" data-post="${post.id}" data-slot="${k}" aria-pressed="${post.slot === k ? 'true' : 'false'}">${label}</button>`)}</div>
      <div class="two"><label class="b-btn ghost small file-btn">Change photo<input class="vh" type="file" accept="image/*" data-on="fixPhoto" data-post="${post.id}"></label>
      <button type="button" class="b-btn ghost small danger-text" data-act="fixDelete" data-post="${post.id}">Delete</button></div></div>` : ''}`;
}
actions.fixToggle = (el) => { fixing = fixing?.id === el.dataset.post ? null : { id: el.dataset.post }; setDirty('mealfix', false); repaint(); };
actions.fixSlot = async (el) => {
  await busy(el, async () => {
    await api.updatePost(seen.get(el.dataset.post), { slot: el.dataset.slot });
    toast('Meal changed to ' + SLOT[el.dataset.slot].toLowerCase()); repaint();
  });
};
async function sendPhoto(postId) {
  const state = fixing;
  try {
    await api.updatePost(seen.get(postId), { blob: state.blob });
    plateJobs.delete(postId); fixing = null; setDirty('mealfix', false); toast('Photo changed');
  } catch (e) { console.error(e); state.error = errMsg(e); toast(state.error, 'error'); }
  repaint();
}
inputs.fixPhoto = async (el) => {
  const file = el.files?.[0]; if (!file) return;
  const id = el.dataset.post;
  await busy(el.closest('label'), async () => {
    fixing = { id, blob: await resizeImage(file) };
    setDirty('mealfix');
    await sendPhoto(id);
  });
};
actions.fixRetry = async (el) => { await busy(el, () => sendPhoto(el.dataset.post)); };
actions.fixDelete = async (el) => {
  const post = seen.get(el.dataset.post);
  if (!await confirmSheet({ title: 'Delete this meal?', text: 'The photo, stickers and replies go with it. This cannot be undone.', yes: 'Delete', no: 'Keep it', danger: true })) return;
  const { warning } = await api.deletePost(post);
  fixing = null; drafts.delete(post.id); setDirty('reply:' + post.id, false); setDirty('mealfix', false);
  toast(warning || 'Meal deleted', warning ? 'error' : 'ok');
  if (S.route === `/post/${post.id}`) navigate(isCoach() ? '#/me/meals' : '#/meals'); else repaint();
};

// ---------- Post detail ----------
// "Reply" links open the meal with the reply box ready
let wantReply = '';
document.addEventListener('click', (ev) => { const a = ev.target.closest?.('[data-reply]'); if (a) wantReply = a.dataset.reply; });
export async function postView({ id }) {
  const post = await api.getPost(id);
  if (!post) throw new Error('This post was not found. It may have been removed.');
  const [client, comments, reactions] = await Promise.all([
    S.client?.id === post.client_id ? Promise.resolve(S.client) : api.getClient(post.client_id),
    api.getComments(post.client_id), api.getReactions(post.client_id),
  ]);
  const people = await loadPeople([client?.main_coach_id, ...comments.filter((c) => c.post_id === id).map((c) => c.author_id), ...reactions.filter((r) => r.post_id === id).map((r) => r.author_id)]);
  let url = '';
  if (post.photo_path) { try { url = (await api.signedUrls([post.photo_path]))[post.photo_path]; } catch (e) { toast(errMsg(e), 'error'); } }
  const own = owns(post);
  const link = own ? back(isCoach() ? '#/me/meals' : '#/meals', 'Meals')
    : S.prev === '/home' ? back('#/home', 'Needs you')
    : client?.is_self || S.prev === '/team' ? back('#/team', 'Team') : back('#/client/' + post.client_id, client?.full_name || 'Client');
  const kind = post.kind === 'meal' ? (SLOT[post.slot] || 'Meal') : post.kind === 'weighin' ? 'Weigh-in' : 'Note';
  return { html: html`
    ${link}
    <div class="stack-sm">
      <h1 class="b-title">${kind} <em>${fmtTime(post.created_at)}</em></h1>
      <p class="b-sub">${own ? '' : (client?.full_name || '') + ', '}${fmtDate(dateOfIso(post.created_at))}</p>
    </div>
    <div class="b-card meal-card whole">
      ${post.photo_path ? html`<div class="meal-photo">${photoImg(url, kind + ' photo')}${stickerBadge(reactions, post)}</div>` : ''}
      <div class="meal-body">${post.caption ? html`<p class="b-label"><b>${post.caption}</b></p>` : ''}${mealThread(post, { client, comments, reactions, people })}</div>
    </div>`, opts: { tab: own ? (isCoach() ? 'me' : 'meals') : client?.is_self ? 'team' : 'clients' },
    after: () => {
      if (wantReply !== id) return;
      wantReply = '';
      const box = document.querySelector('.reply input');
      box?.scrollIntoView({ block: 'center' }); box?.focus({ preventScroll: true });
    } };
}

// ---------- 13-week sheet table ----------
export function sheetTable(rows) {
  return html`<div class="sheet-scroll"><table class="sheet"><thead><tr><th></th>${Array.from({ length: 13 }, (_, i) => html`<th>${i}</th>`)}<th>Change</th></tr></thead><tbody>
    ${rows.map((r) => html`<tr><th scope="row">${r.label}</th>${r.cells.map((v) => html`<td class="b-num ${r.auto ? 'auto' : ''}">${v === null ? '' : r.date ? fmtDate(v) : fmtNum(v, r.d)}</td>`)}<td class="b-num chg-col">${r.change === null || r.change === undefined ? '' : fmtDelta(r.change, r.d)}</td></tr>`)}
  </tbody></table></div>`;
}
