/* shared.js - pieces used by both the client and the coach app: post detail with reactions and comments,
   the 13-week sheet table, signed photo helpers. */
import { html, raw, busy, toast, fmtTime, fmtDate, dateOfIso, fmtNum, fmtDelta, initials, firstName, errMsg } from './util.js';
import * as api from './api.js';
import { S, actions, forms, isCoach, back, avatar, reroute } from './shell.js';

export const REACTIONS = [
  { kind: 'heart', label: 'Heart', sym: '\u2665\uFE0E' },
  { kind: 'like', label: 'Like', sym: '' },
  { kind: 'fire', label: 'Fire', sym: '' },
  { kind: 'clean_plate', label: 'Clean plate', sym: '' },
  { kind: 'protein', label: 'Protein on point', sym: '' },
  { kind: 'proud', label: 'Proud of you', sym: '' },
];
export const SLOT = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };

// ---------- Plate check (AI) ----------
export function plateBar(plate, { compact = false } = {}) {
  const p = Number(plate.protein) || 0, v = Number(plate.veg) || 0, c = Number(plate.carbs) || 0;
  return html`<div class="plate ${compact ? 'compact' : ''}"><div class="plate-bar" role="img" aria-label="Plate: ${p}% protein, ${v}% vegetables, ${c}% carbs"><i class="p" style="width:${p}%"></i><i class="v" style="width:${v}%"></i><i class="c" style="width:${c}%"></i></div>
    <div class="plate-legend"><span><b class="dot-p"></b>Protein ${p}</span><span><b class="dot-v"></b>Veg ${v}</span><span><b class="dot-c"></b>Carbs ${c}</span><span class="plate-target">Target 50 : 30 : 20</span></div>
    ${!compact && plate.tip ? html`<p class="plate-tip">${plate.tip}</p>` : ''}</div>`;
}
export const plateJobs = new Map(); // post_id -> {state: 'running' | 'failed', reason}
export function runPlate(postId) {
  plateJobs.set(postId, { state: 'running' });
  return api.ai({ action: 'plate', post_id: postId }).then(() => { plateJobs.delete(postId); })
    .catch((e) => { console.warn('Plate check failed:', e); plateJobs.set(postId, { state: 'failed', reason: errMsg(e) }); })
    .finally(() => { api.invalidate(); if (S.route === `/post/${postId}` || S.route === '/meals') { S.keepScroll = true; reroute(); } });
}
actions.plateRetry = (el) => { runPlate(el.dataset.post); S.keepScroll = true; reroute(); };

export function photoImg(url, alt = '', cls = '') {
  return url ? html`<img class="${cls}" src="${url}" alt="${alt}" loading="lazy">` : html`<div class="noimg ${cls}">No photo</div>`;
}

// ---------- Post detail ----------
export async function postView({ id }) {
  const post = await api.getPost(id);
  if (!post) throw new Error('This post was not found. It may have been removed.');
  const [client, comments, reactions] = await Promise.all([
    isCoach() ? api.getClient(post.client_id) : Promise.resolve(S.client),
    api.getComments(post.client_id), api.getReactions(post.client_id),
  ]);
  const cs = comments.filter((c) => c.post_id === post.id);
  const rs = reactions.filter((r) => r.post_id === post.id);
  let names = {};
  try { (await api.getProfiles(cs.map((c) => c.author_id).concat(rs.map((r) => r.author_id)))).forEach((p) => { names[p.id] = p; }); } catch (e) { console.warn(e); }
  let url = '';
  if (post.photo_path) { try { url = (await api.signedUrls([post.photo_path]))[post.photo_path]; } catch (e) { toast(e.message, 'error'); } }
  const meId = S.me.id;
  const nameOf = (uid) => (uid === client?.user_id ? client.full_name : names[uid]?.full_name || 'Coach');
  const plate = post.plate;
  const wantsPlate = post.kind === 'meal' && post.photo_path;
  if (wantsPlate && !plate && !plateJobs.has(post.id)) runPlate(post.id); // older posts get checked once when opened
  const job = plateJobs.get(post.id);
  const plateBlock = plate ? html`<div class="b-card pad">${plateBar(plate)}</div>`
    : !wantsPlate ? ''
    : job?.state === 'failed' ? html`<p class="b-sub plate-note">Plate check unavailable: ${job.reason} <a href="#" class="linkbtn" data-act="plateRetry" data-post="${post.id}">Try again</a></p>`
    : html`<p class="b-sub plate-note"><span class="spin sm"></span> Checking the plate...</p>`;
  return { html: html`
    ${back(isCoach() ? `#/client/${post.client_id}` : '#/meals', isCoach() ? client?.full_name || 'Client' : 'Meals')}
    <div class="stack-sm">
      <h1 class="b-title">${post.kind === 'meal' ? (SLOT[post.slot] || 'Meal') : post.kind === 'weighin' ? 'Weigh-in' : 'Note'} <em>${fmtTime(post.created_at)}</em></h1>
      <p class="b-sub">${isCoach() ? (client?.full_name || '') + ' · ' : ''}${fmtDate(dateOfIso(post.created_at))}</p>
    </div>
    ${post.photo_path ? html`<div class="b-card photo-card">${photoImg(url, 'Meal photo')}</div>` : ''}
    ${post.caption ? html`<p class="b-lede"><b>${post.caption}</b></p>` : ''}
    ${plateBlock}
    <div class="chips" role="group" aria-label="Reactions">${REACTIONS.map((r) => {
      const n = rs.filter((x) => x.kind === r.kind).length; const mine = rs.find((x) => x.kind === r.kind && x.author_id === meId);
      return html`<button class="b-chip btn ${mine ? 'on' : ''}" data-act="react" data-post="${post.id}" data-client="${post.client_id}" data-kind="${r.kind}" data-mine="${mine?.id || ''}" aria-pressed="${mine ? 'true' : 'false'}">${r.sym} ${r.label}${n ? html` <span class="b-num">${n}</span>` : ''}</button>`;
    })}</div>
    ${rs.length ? html`<p class="b-sub">${rs.map((r) => `${REACTIONS.find((x) => x.kind === r.kind)?.label} · ${firstName(nameOf(r.author_id))}`).join('   ')}</p>` : ''}
    <section class="stack-sm"><p class="b-label"><b>Comments</b></p>
      <div class="thread">${cs.length ? cs.map((c) => {
        const mine = c.author_id === meId;
        return html`<div class="msg ${mine ? 'mine' : ''}">${mine ? '' : avatar(nameOf(c.author_id), 'sm')}<div class="bubble"><span class="who">${mine ? 'You' : nameOf(c.author_id)}</span>${c.body}<span class="when">${fmtDate(dateOfIso(c.created_at))} ${fmtTime(c.created_at)}</span></div></div>`;
      }) : html`<p class="b-sub">No comments yet.</p>`}</div>
      <form class="reply" data-form="comment" data-post="${post.id}" data-client="${post.client_id}">
        <textarea name="body" rows="2" placeholder="${isCoach() ? 'Write a reply' : 'Reply to your coach'}" aria-label="Comment"></textarea>
        <button class="b-btn" type="submit">Send</button>
      </form>
    </section>`, opts: { tab: isCoach() ? 'clients' : 'meals' } };
}
actions.react = async (el) => {
  await busy(el, async () => {
    const d = el.dataset;
    if (d.mine) await api.removeReaction(d.mine);
    else { await api.addReaction({ client_id: d.client, post_id: d.post, author_id: S.me.id, kind: d.kind }); api.notifyBg({ type: 'reaction', client_id: d.client, target_id: d.post }); }
    S.keepScroll = true; reroute();
  });
};
forms.comment = async (form) => {
  const body = form.body.value.trim();
  if (!body) return toast('Write something first.', 'error');
  await busy(form.querySelector('[type=submit]'), async () => {
    await api.addComment({ client_id: form.dataset.client, post_id: form.dataset.post, author_id: S.me.id, body });
    api.notifyBg({ type: 'comment', client_id: form.dataset.client, target_id: form.dataset.post });
    S.keepScroll = true; reroute();
  });
};

// ---------- 13-week sheet table ----------
export function sheetTable(rows) {
  return html`<div class="sheet-scroll"><table class="sheet"><thead><tr><th></th>${Array.from({ length: 13 }, (_, i) => html`<th>${i}</th>`)}<th>Change</th></tr></thead><tbody>
    ${rows.map((r) => html`<tr><th scope="row">${r.label}</th>${r.cells.map((v) => html`<td class="b-num ${r.auto ? 'auto' : ''}">${v === null ? '' : r.date ? fmtDate(v) : fmtNum(v, r.d)}</td>`)}<td class="b-num chg-col">${r.change === null || r.change === undefined ? '' : fmtDelta(r.change, r.d)}</td></tr>`)}
  </tbody></table></div>`;
}
