/* coach.js - the coach app: Needs you, Clients, add client, client profile, daily plan, Review picker,
   monitoring sheet and Team board. The review flow itself lives in review.js. */
import { html, raw, busy, toast, num, fmtNum, fmtDelta, fmtDate, fmtDateY, fmtTime, dateOfIso, today, dayNumber, daysBetween, addDays, ago, waLink, firstName, errMsg, formError, esc, icon } from './util.js';
import * as api from './api.js';
import { S, actions, inputs, forms, back, avatar, chip, lede, navigate, reroute, setView } from './shell.js';
import { computeNeeds, rawReorder, checklistCount, firstLast, buildSheet, reviewLabel, autoKind, coachDone, doneReviews, KIND_LABEL } from './plan.js';
import { photoImg, sheetTable, SLOT } from './shared.js';
import { pushCard } from './push.js';

// ---------- data for the coach screens ----------
async function loadCoach() {
  const clients = await api.getClients();
  const ids = clients.map((c) => c.id);
  const since = new Date(Date.now() - 14 * 86400000).toISOString();
  const [reviews, posts, comments, reactions, helpers] = await Promise.all([
    api.getAllReviews(ids), api.getRecentPosts(ids, since), api.getCommentsFor(ids, since), api.getReactionsFor(ids, since), api.getHelpers(ids),
  ]);
  const mine = new Set(helpers.filter((h) => h.coach_id === S.me.id).map((h) => h.client_id));
  clients.forEach((c) => { if (c.main_coach_id === S.me.id) mine.add(c.id); });
  return { clients, reviews, posts, comments, reactions, helpers, mine };
}
const lastActivity = (c, d) => {
  const p = d.posts.find((x) => x.client_id === c.id);
  const r = d.reviews.filter((x) => x.client_id === c.id && x.status === 'done').pop();
  const dates = [p ? dateOfIso(p.created_at) : '', r ? r.review_date : ''].filter(Boolean).sort();
  const last = dates[dates.length - 1];
  return last ? (daysBetween(last, today()) === 0 ? 'Active today' : `Active ${daysBetween(last, today())}d ago`) : 'No activity yet';
};
const clientRow = (c, sub, right = '') => html`<a class="b-row linkrow" href="#/client/${c.id}">${avatar(c.full_name)}<span class="grow"><span class="b-label"><b>${c.full_name}</b></span><span class="b-sub block">${sub}</span></span>${right}</a>`;

// =================== NEEDS YOU ===================
export async function homeView() {
  const [d, pc] = await Promise.all([loadCoach(), pushCard()]);
  const mineClients = d.clients.filter((c) => d.mine.has(c.id));
  const n = computeNeeds({ ...d, clients: mineClients }, S.me);
  let urls = {};
  const thumbPaths = n.answer.flatMap((a) => a.posts.slice(0, 3).map((p) => p.photo_path));
  try { urls = await api.signedUrls(thumbPaths); } catch (e) { toast(errMsg(e), 'error'); }
  const group = (title, list, render) => list.length ? html`<section class="stack-sm"><p class="b-sub grp-label">${title}</p><div class="b-card">${list.map(render)}</div></section>` : '';
  const plain = (x) => clientRow(x.client, x.text, chip(x.tag, x.hot ? 'orange' : 'fill'));
  const title = n.total === 0 ? html`You are <em>all caught up</em>.` : html`${n.total} ${n.total === 1 ? 'person' : 'people'} <em>${n.total === 1 ? 'needs you' : 'need you'}</em> today.`;
  return { html: html`
    <h1 class="b-display">${title}</h1>
    ${n.total === 0 ? lede('Nothing is waiting.', mineClients.length ? 'Enjoy the quiet, or open Clients to say hello.' : 'Add your first client in Clients.') : lede('Sorted by who needs you first.', 'Tap a name to open their page.')}
    ${pc}
    ${group('Review due', n.review, plain)}
    ${group('Posts to answer', n.answer, (x) => html`<a class="b-row linkrow top" href="#/client/${x.client.id}">${avatar(x.client.full_name)}<span class="grow"><span class="b-label"><b>${x.client.full_name}</b></span><span class="b-sub block">${x.text}</span><span class="thumbs">${x.posts.slice(0, 3).map((p) => photoImg(urls[p.photo_path], 'Meal', 'thumb'))}</span></span>${chip(x.tag, 'orange')}</a>`)}
    ${group('Gone quiet', n.quiet, plain)}
    ${group('Stalled', n.stalled, plain)}
    ${group('Reorder soon', n.reorder, plain)}
    ${group('Reorder due', n.lifeReorder, plain)}
    ${group('Day 90 done without lifestyle', n.close, plain)}`, opts: { tab: 'home' } };
}

// =================== CLIENTS ===================
const cl = { scope: 'mine', q: '' };
export async function clientsView() {
  const d = await loadCoach();
  let pushOff = new Set();
  try { pushOff = new Set(await api.clientsWithoutPush()); } catch (e) { toast('Could not check who has notifications on: ' + errMsg(e), 'error'); }
  const list = d.clients.filter((c) => (cl.scope === 'all' ? true : d.mine.has(c.id)));
  return { html: html`
    <h1 class="b-display">Your <em>clients</em>.</h1>
    <input class="search" type="search" placeholder="Search by name" data-on="clientSearch" value="${cl.q}" aria-label="Search clients">
    <div class="chips"><button class="b-chip btn ${cl.scope === 'mine' ? 'on' : ''}" data-act="clScope" data-s="mine">My clients</button><button class="b-chip btn ${cl.scope === 'all' ? 'on' : ''}" data-act="clScope" data-s="all">Whole team</button></div>
    <div class="b-card" id="clientList">${list.length ? list.map((c) => html`<div data-name="${c.full_name.toLowerCase()}">${clientRow(c, `Day ${dayNumber(c)} · ${lastActivity(c, d)}${pushOff.has(c.id) ? ' · Notifications off' : ''}`, c.status !== 'active' ? chip(c.status, 'fill') : '')}</div>`) : html`<div class="b-row"><span class="b-sub">No clients here yet.</span></div>`}</div>
    <a class="b-btn" href="#/clients/new">+ Add client</a>`, opts: { tab: 'clients' }, after: () => inputs.clientSearch(document.querySelector('.search')) };
}
inputs.clientSearch = (el) => {
  if (!el) return; cl.q = el.value; const q = cl.q.trim().toLowerCase();
  document.querySelectorAll('#clientList [data-name]').forEach((r) => { r.hidden = !!q && !r.dataset.name.includes(q); });
};
actions.clScope = (el) => { cl.scope = el.dataset.s; S.keepScroll = true; reroute(); };

let added = null;
const inviteText = (name, link) => `Hi ${firstName(name)}, this is your coaching link for #transformwithST. Open it on your phone to create your account: ${link}`;
function invitePanel(c, token) {
  const link = api_invite(token);
  return html`<div class="b-card pad stack-sm"><p class="b-label"><b>Invite link</b></p><p class="b-sub linkbox">${link}</p>
    <div class="two"><button class="b-btn ghost" data-act="copy" data-text="${link}">${icon('copy')} Copy</button>
    <a class="b-btn ghost" target="_blank" rel="noopener" href="${waLink(c.phone, inviteText(c.full_name, link)) || 'https://wa.me/?text=' + encodeURIComponent(inviteText(c.full_name, link))}">${icon('wa')} Send on WhatsApp</a></div></div>`;
}
const api_invite = (t) => api.INVITE_BASE + t;

export function newClientView() {
  if (added) {
    const c = added;
    return { html: html`<h1 class="b-display">${firstName(c.full_name)} is <em>added</em>.</h1>${lede('Now send the invite link.', 'They open it on their phone and create their own account.')}
      ${invitePanel(c, c.invite_token)}<a class="b-btn" href="#/client/${c.id}">Open ${firstName(c.full_name)}'s page</a><button class="b-btn ghost" data-act="addAnother">Add another client</button>`, opts: { tab: 'clients' } };
  }
  const f = (label, name, type = 'text', extra = '') => html`<label class="field"><span>${label}</span><input name="${name}" type="${type}" ${raw(extra)}></label>`;
  return { html: html`${back('#/clients', 'Clients')}<h1 class="b-title">Add a <em>client</em></h1>
    <form class="stack" data-form="newclient" novalidate><div class="err" data-err hidden></div>
      ${f('Full name', 'full_name', 'text', 'required autocomplete="off"')}
      ${f('Phone (WhatsApp)', 'phone', 'tel', 'inputmode="tel" placeholder="0812..."')}
      <label class="field"><span>Sex</span><select name="sex"><option value="">Choose</option><option value="female">Female</option><option value="male">Male</option></select></label>
      ${f('Birth year', 'birth_year', 'number', 'inputmode="numeric" min="1930" max="2015" placeholder="1985"')}
      ${f('Height, cm', 'height_cm', 'number', 'inputmode="decimal" min="100" max="230" placeholder="165"')}
      <label class="field"><span>Start date</span><input name="start_date" type="date" value="${today()}" required></label>
      <p class="b-sub">Main coach: ${S.me.full_name} (you)</p>
      <button class="b-btn" type="submit">Add client</button></form>`, opts: { tab: 'clients' } };
}
actions.addAnother = () => { added = null; reroute(); };
forms.newclient = async (form) => {
  const v = (n) => form[n].value.trim();
  if (!v('full_name')) return formError(form, 'Enter the client\'s full name.');
  if (!v('start_date')) return formError(form, 'Choose a start date.');
  if (!S.me.team_id) return formError(form, 'Your account is not in a team yet, so a client cannot be added. Ask your team leader.');
  formError(form, '');
  await busy(form.querySelector('[type=submit]'), async () => {
    added = await api.insertClient({
      team_id: S.me.team_id, main_coach_id: S.me.id, full_name: v('full_name'), phone: v('phone') || null, sex: v('sex') || null,
      birth_year: num(v('birth_year')), height_cm: num(v('height_cm')), start_date: v('start_date'), status: 'active',
      plan: { duo: false, reset: false, omega: false, cold_water: true },
    });
    reroute();
  }, (m) => formError(form, 'Could not add the client: ' + m));
};

// =================== CLIENT PROFILE ===================
const inviteOverride = {};
export async function clientView({ id }) {
  const c = await api.getClient(id);
  if (!c) throw new Error('This client was not found, or you do not have access.');
  const [reviews, helpers, posts, teamCoaches] = await Promise.all([api.getReviews(id), api.getHelpers([id]), api.getPosts(id, 6), S.me.team_id ? api.getTeamCoaches(S.me.team_id).catch(() => []) : []]);
  let profs = [];
  try { profs = await api.getProfiles([c.main_coach_id, ...helpers.map((h) => h.coach_id)].filter(Boolean)); } catch (e) { console.warn(e); }
  const by = Object.fromEntries([...profs, ...teamCoaches].map((p) => [p.id, p]));
  let urls = {};
  try { urls = await api.signedUrls(posts.map((p) => p.photo_path)); } catch (e) { toast(errMsg(e), 'error'); }
  const day = dayNumber(c); const age = c.birth_year ? new Date().getFullYear() - c.birth_year : null;
  const key = (f, label, d) => { const x = firstLast(reviews, f); const ch = x.n > 1 ? x.last - x.first : null; return html`<div class="b-card tile"><span class="b-sub">${label}</span><span class="tile-v b-num">${ch === null ? '-' : fmtDelta(ch, d)}</span><span class="b-sub">${x.last === null ? 'no data' : 'now ' + fmtNum(x.last, d)}</span></div>`; };
  const sorted = [...reviews].sort((a, b) => (a.review_date + a.created_at).localeCompare(b.review_date + b.created_at));
  const lastDate = sorted.length ? sorted[sorted.length - 1].review_date : today();
  const defDate = addDays(lastDate < today() ? today() : lastDate, 14);
  const closeDate = addDays(c.start_date, 89);
  const closed = reviews.some((r) => r.kind === 'close' && r.status === 'done');
  const token = inviteOverride[c.id] || c.invite_token;
  const addable = teamCoaches.filter((p) => p.id !== c.main_coach_id && !helpers.some((h) => h.coach_id === p.id));
  const wa = waLink(c.phone, `Hi ${firstName(c.full_name)}, `);
  const lifeCard = c.status === 'lifestyle'
    ? html`<a class="b-card b-row linkrow" href="#/client/${c.id}/lifestyle"><span class="grow"><span class="b-label"><b>Lifestyle plan</b></span><span class="b-sub block">Next reorder ${fmtDateY(rawReorder(c))}. Tap to change.</span></span><span class="chev">›</span></a>`
    : day > 85 ? html`<a class="b-card b-row linkrow life-card" href="#/client/${c.id}/lifestyle"><span class="grow"><span class="b-label"><b>${day > 90 ? 'Day 90 is done' : 'Day 90 is coming'}: start lifestyle plan</b></span><span class="b-sub block">LifePak and Marine Omega daily, on a monthly repeat.</span></span><span class="chev">›</span></a>` : '';
  return { html: html`
    ${back('#/clients', 'Clients')}
    <div class="profile-head">${avatar(c.full_name, 'lg')}<div><h1 class="b-title">${c.full_name}</h1><p class="b-sub">${day > 90 ? 'Lifestyle · day ' + day : `Day ${day} of 90`}${c.height_cm ? ' · ' + fmtNum(c.height_cm, 0) + ' cm' : ''}${age ? ' · ' + age + ' years' : ''}</p></div></div>
    <div class="tiles three">${key('weight', 'Weight, kg', 1)}${key('body_fat', 'Body fat, %', 1)}${key('navel', 'Navel, cm', 1)}</div>
    <div class="two">${wa ? html`<a class="b-btn ghost" href="${wa}" target="_blank" rel="noopener">${icon('wa')} WhatsApp</a>` : html`<button class="b-btn ghost" data-act="noPhone">${icon('wa')} WhatsApp</button>`}
      <a class="b-btn" href="#/client/${c.id}/review/new">Start review</a></div>
    <div class="b-card">
      <a class="b-row linkrow" href="#/client/${c.id}/plan"><span class="grow"><span class="b-label">Daily plan</span><span class="b-sub block">${checklistCount(c)} items a day${c.plan?.duo ? ' · Ultimate Duo' : ''}${c.plan?.reset ? ' · RESET' : ''}</span></span><span class="chev">›</span></a>
      <div class="b-row top"><span class="grow"><span class="b-label">Coaches</span>
        <span class="b-sub block">Main: ${by[c.main_coach_id]?.full_name || 'unknown'}</span>
        ${helpers.map((h) => html`<span class="b-sub block">Helper: ${by[h.coach_id]?.full_name || 'coach'} <button class="linkbtn" data-act="rmHelper" data-client="${c.id}" data-coach="${h.coach_id}" aria-label="Remove helper">Remove</button></span>`)}
        <details class="mini"><summary>+ Add helper</summary>${addable.length ? html`<div class="inline"><select id="helperSel" aria-label="Helper coach">${addable.map((p) => html`<option value="${p.id}">${p.full_name}</option>`)}</select><button class="b-chip btn on" data-act="addHelper" data-client="${c.id}">Add</button></div>` : html`<p class="b-sub">No other coaches in your team to add.</p>`}</details></span></div>
      <div class="b-row top"><span class="grow"><span class="b-label">Invite status</span>
        ${c.user_id ? html`<span class="b-sub block">Joined the app${c.consent_at ? ' on ' + fmtDate(dateOfIso(c.consent_at)) : ''}.</span>
          <details class="mini"><summary>Reset password</summary><div class="inline"><input id="newPw" type="text" placeholder="New password (6+ characters)" autocomplete="off" aria-label="New password"><button class="b-chip btn on" data-act="resetPw" data-user="${c.user_id}">Set</button></div></details>`
          : html`<span class="b-sub block">Has not joined yet.</span>${token ? invitePanel(c, token) : ''}<button class="b-chip btn" data-act="newInvite" data-client="${c.id}">New link</button>`}</span></div>
    </div>
    <section class="stack-sm"><p class="b-label"><b>Timeline</b></p>
      <div class="b-card">${sorted.length ? sorted.map((r) => html`<a class="b-row linkrow" href="#/client/${c.id}/review/${r.id}"><span class="mk ${r.status === 'done' ? 'done' : ''}">${r.status === 'done' ? '✓' : ''}</span><span class="grow"><span class="b-label">${reviewLabel(c, r, reviews)}</span><span class="b-sub block">${r.status === 'done' ? 'Done' : 'Planned'} · ${fmtDate(r.review_date)} · Day ${daysBetween(c.start_date, r.review_date) + 1}</span></span><span class="chev">›</span></a>`) : html`<div class="b-row"><span class="b-sub">No reviews yet. Start with the kickstart.</span></div>`}
        <details class="b-row dashed"><summary>+ Add review</summary><div class="inline"><input type="date" id="addRevDate" value="${defDate}" aria-label="Review date"><button class="b-chip btn on" data-act="addReview" data-client="${c.id}">Add</button></div></details></div>
      <div class="b-card"><div class="b-row"><span class="mk ${closed ? 'done' : ''}">${closed ? '✓' : ''}</span><span class="grow"><span class="b-label">Day 90 close</span><span class="b-sub block">${fmtDateY(closeDate)}</span></span>${chip(day > 90 ? 'Reached' : `${90 - day + 1} days to go`, day > 90 ? 'teal' : 'fill')}</div></div></section>
    ${lifeCard}
    <div class="b-card"><a class="b-row linkrow" href="#/client/${c.id}/compare"><span class="grow"><span class="b-label">Compare photos</span><span class="b-sub block">Before and after, and a share card</span></span><span class="chev">›</span></a>
      <a class="b-row linkrow" href="#/client/${c.id}/challenge"><span class="grow"><span class="b-label">Challenge pack</span><span class="b-sub block">Day 0 against latest, with photos, as a ZIP</span></span><span class="chev">›</span></a>
      <a class="b-row linkrow" href="#/client/${c.id}/sheet"><span class="grow"><span class="b-label">Monitoring sheet</span><span class="b-sub block">13-week table you can print</span></span><span class="chev">›</span></a></div>
    <section class="stack-sm"><p class="b-label"><b>Recent posts</b></p>
      ${posts.length ? html`<div class="b-card">${posts.map((p) => html`<a class="b-row linkrow" href="#/post/${p.id}">${photoImg(urls[p.photo_path], 'Meal', 'thumb')}<span class="grow"><span class="b-label">${SLOT[p.slot] || 'Post'}</span><span class="b-sub block">${fmtDate(dateOfIso(p.created_at))} ${fmtTime(p.created_at)}${p.caption ? ' · ' + p.caption : ''}</span></span><span class="chev">›</span></a>`)}</div>` : html`<div class="b-card pad"><p class="b-sub">${c.user_id ? 'No posts yet.' : 'Posts appear after the client joins.'}</p></div>`}</section>`, opts: { tab: 'clients' } };
}
actions.noPhone = () => toast('There is no phone number for this client yet.', 'error');
actions.addHelper = async (el) => {
  const sel = document.getElementById('helperSel');
  await busy(el, async () => { await api.addHelper(el.dataset.client, sel.value); toast('Helper added'); reroute(); });
};
actions.rmHelper = async (el) => {
  if (!confirm('Remove this helper coach?')) return;
  await busy(el, async () => { await api.removeHelper(el.dataset.client, el.dataset.coach); reroute(); });
};
actions.addReview = async (el) => {
  const date = document.getElementById('addRevDate').value; if (!date) return toast('Choose a date for the review.', 'error');
  await busy(el, async () => {
    const c = await api.getClient(el.dataset.client); const rs = await api.getReviews(c.id);
    await api.saveReview(null, { client_id: c.id, kind: autoKind(c, rs), status: 'planned', review_date: date, created_by: S.me.id });
    toast('Review planned for ' + fmtDate(date)); reroute();
  });
};
actions.newInvite = async (el) => {
  await busy(el, async () => {
    const r = await api.accountAuthed({ action: 'new_invite', client_id: el.dataset.client });
    inviteOverride[el.dataset.client] = r.invite_token; api.invalidate(); toast('New invite link ready'); reroute();
  });
};
actions.resetPw = async (el) => {
  const pw = document.getElementById('newPw').value.trim();
  if (pw.length < 6) return toast('Choose a password with at least 6 characters.', 'error');
  await busy(el, async () => { await api.accountAuthed({ action: 'set_password', user_id: el.dataset.user, password: pw }); document.getElementById('newPw').value = ''; toast('Password changed. Tell the client the new password.'); });
};

// =================== DAILY PLAN ===================
export async function planView({ id }) {
  const c = await api.getClient(id);
  if (!c) throw new Error('This client was not found.');
  const p = c.plan || {};
  const sw = (key, title, sub, locked) => html`<button class="b-row switch-row" data-act="${locked ? 'planLocked' : 'planToggle'}" data-client="${c.id}" data-key="${key}" role="switch" aria-checked="${locked || !!p[key]}"><span class="grow"><span class="b-label">${title}</span><span class="b-sub block">${sub}</span></span><span class="sw ${locked || p[key] ? 'on' : ''}"><i></i></span></button>`;
  return { html: html`${back('#/client/' + c.id, c.full_name)}<h1 class="b-title">Daily <em>plan</em></h1>
    ${lede(`${checklistCount(c)} items a day.`, 'These switches change the checklist ' + firstName(c.full_name) + ' sees on Today.')}
    <div class="b-card">${sw('pack', 'ageLOC® TRME® pack', 'Jumpstart, CS Control, MC Complex, MyEDGE, LifePak, TrimShake. Always on.', true)}
      ${sw('duo', 'Ultimate Duo', 'R2 Day, R2 Night, Y-Span')}${sw('reset', 'RESET', '2 softgels at noon')}${sw('omega', 'Marine Omega', 'Taken with breakfast')}${sw('cold_water', 'Cold water reminder', 'Shows a Cold water only chip on Today')}</div>
    <p class="b-sub center">Checklist: ${checklistCount(c)} items a day</p>
    <a class="b-btn" href="#/client/${c.id}">Done</a>`, opts: { tab: 'clients' } };
}
actions.planLocked = () => toast('The ageLOC® TRME® pack is always part of the plan.');
actions.planToggle = async (el) => {
  const c = await api.getClient(el.dataset.client); const plan = { ...(c.plan || {}), [el.dataset.key]: !(c.plan || {})[el.dataset.key] };
  await busy(el, async () => { await api.updateClient(c.id, { plan }); S.keepScroll = true; reroute(); });
};

// =================== REVIEW TAB ===================
export async function reviewTabView() {
  const d = await loadCoach();
  const t = today(); const byId = new Map(d.clients.map((c) => [c.id, c]));
  const due = d.reviews.filter((r) => r.status === 'planned' && r.review_date <= addDays(t, 7) && byId.has(r.client_id) && d.mine.has(r.client_id)).sort((a, b) => a.review_date.localeCompare(b.review_date));
  const act = d.clients.filter((c) => c.status === 'active' && d.mine.has(c.id));
  return { html: html`<h1 class="b-display">Start a <em>review</em>.</h1>${lede('Pick a client.', 'Planned reviews come first.')}
    ${due.length ? html`<section class="stack-sm"><p class="b-sub grp-label">Planned this week</p><div class="b-card">${due.map((r) => { const c = byId.get(r.client_id); return html`<a class="b-row linkrow" href="#/client/${c.id}/review/${r.id}">${avatar(c.full_name)}<span class="grow"><span class="b-label"><b>${c.full_name}</b></span><span class="b-sub block">${KIND_LABEL[r.kind] || 'Review'} · ${r.review_date < t ? 'overdue since ' : ''}${fmtDate(r.review_date)}</span></span>${chip(r.review_date <= t ? 'Due' : fmtDate(r.review_date), r.review_date <= t ? 'orange' : 'fill')}</a>`; })}</div></section>` : ''}
    <section class="stack-sm"><p class="b-sub grp-label">All my active clients</p><div class="b-card">${act.length ? act.map((c) => html`<a class="b-row linkrow" href="#/client/${c.id}/review/new">${avatar(c.full_name)}<span class="grow"><span class="b-label">${c.full_name}</span><span class="b-sub block">Day ${dayNumber(c)}</span></span><span class="chev">›</span></a>`) : html`<div class="b-row"><span class="b-sub">No active clients yet.</span></div>`}</div></section>`, opts: { tab: 'review' } };
}

// =================== MONITORING SHEET ===================
export async function sheetView({ id }) {
  const c = await api.getClient(id);
  if (!c) throw new Error('This client was not found.');
  const reviews = await api.getReviews(id);
  let coachName = S.me.id === c.main_coach_id ? S.me.full_name : '';
  if (!coachName) { try { coachName = (await api.getProfiles([c.main_coach_id]))[0]?.full_name || ''; } catch (e) { console.warn(e); } }
  const age = c.birth_year ? new Date().getFullYear() - c.birth_year : null;
  return { html: html`${back('#/client/' + c.id, c.full_name)}
    <div class="sheet-head"><h1 class="b-title"><em>Monitoring</em> sheet</h1>
      <p class="b-sub">${c.full_name}${c.height_cm ? ' · ' + fmtNum(c.height_cm, 0) + ' cm' : ''}${age ? ' · ' + age + ' years' : ''} · Coach ${coachName || '-'} · Start ${fmtDateY(c.start_date)}</p></div>
    ${sheetTable(buildSheet(c, reviews))}
    <p class="b-sub">Columns are weeks since the start (0 to 12). If there are several entries in a week, the latest is shown. Muscle kg and body fat kg are calculated.</p>
    <button class="b-btn no-print" data-act="print">${icon('print')} Print</button>`, opts: { tab: 'clients', wide: true } };
}
actions.print = () => window.print();

// =================== TEAM ===================
export async function teamView() {
  const t = S.team; const leader = t && (t.leader_id === S.me.id || S.me.role === 'admin');
  if (!leader) return { html: html`<h1 class="b-display">Team <em>board</em>.</h1>${lede('Ask your team leader for the team board.', 'It shows the team code and how each coach is doing.')}`, opts: { tab: 'team' } };
  const d = await loadCoach();
  const coaches = await api.getTeamCoaches(S.me.team_id);
  const now = today(); const wk = addDays(now, -7);
  const stat = (co) => {
    const cs = d.clients.filter((c) => c.main_coach_id === co.id); const ids = new Set(cs.map((c) => c.id));
    const active = cs.filter((c) => c.status === 'active');
    const pl = d.reviews.filter((r) => ids.has(r.client_id) && r.status === 'planned');
    return { co, active: active.length, due: pl.filter((r) => r.review_date >= now && r.review_date <= addDays(now, 2)).length, overdue: pl.filter((r) => r.review_date < now).length, posts: d.posts.filter((p) => ids.has(p.client_id) && dateOfIso(p.created_at) > wk).length };
  };
  const stats = coaches.map(stat);
  const allPlanned = d.reviews.filter((r) => r.review_date <= now), onTime = allPlanned.filter((r) => r.status === 'done').length;
  const pct1 = allPlanned.length ? Math.round((onTime / allPlanned.length) * 100) : null;
  const withAcc = d.clients.filter((c) => c.status === 'active' && c.user_id);
  const posting = withAcc.filter((c) => new Set(d.posts.filter((p) => p.client_id === c.id && dateOfIso(p.created_at) > wk).map((p) => dateOfIso(p.created_at))).size >= 4).length;
  const pct2 = withAcc.length ? Math.round((posting / withAcc.length) * 100) : null;
  return { html: html`<h1 class="b-display">Team <em>board</em>.</h1>
    <div class="b-card pad stack-sm"><p class="b-label"><b>Team code</b></p><div class="between"><span class="code">${t.join_code}</span><button class="b-chip btn" data-act="copy" data-text="${t.join_code}">${icon('copy')} Copy</button></div><p class="b-sub">Coaches join at alvacy.com/app with this code.</p></div>
    <div class="tiles"><div class="b-card tile"><span class="b-sub">Reviews on time</span><span class="tile-v b-num">${pct1 === null ? '-' : pct1 + '%'}</span></div><div class="b-card tile"><span class="b-sub">Clients posting 4+ days this week</span><span class="tile-v b-num">${pct2 === null ? '-' : pct2 + '%'}</span></div></div>
    <section class="stack-sm"><p class="b-sub grp-label">Coaches</p><div class="b-card">${stats.map((s) => html`<div class="b-row top">${avatar(s.co.full_name)}<span class="grow"><span class="b-label"><b>${s.co.full_name}</b></span><span class="chips"><span class="b-chip fill">${s.active} active</span><span class="b-chip fill">${s.due} due</span>${chip(`${s.overdue} overdue`, s.overdue ? 'orange' : 'fill')}<span class="b-chip fill">${s.posts} posts, 7d</span></span></span></div>`)}</div></section>`, opts: { tab: 'team' } };
}
