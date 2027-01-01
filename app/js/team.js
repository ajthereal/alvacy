/* team.js - the Team tab. A team leader sees each coach, what waits for them, their results, the join code and the
   records coaches share; the team leader (or the admin) sets who each coach reports to. A leader inside the team
   (a coach with coaches under them) sees the same board for their own group only. Other coaches see who is in the
   team. The admin also makes separate teams (nothing about their clients is ever shown). Exports teamView */
import { html, raw, busy, today, addDays, daysBetween, dateOfIso, fmtDate, fmtNum, coachName, firstName, formError, waLink } from './util.js?v=6';
import * as api from './api.js?v=6';
import { S, actions, forms, avatar, chip, reroute, sheet } from './shell.js?v=6';
import { computeNeeds, reviewLabel, firstLast } from './plan.js?v=6';
import { loadCoach, myGroup } from './coach.js?v=6';

const two = (title, sub) => html`<span class="grow"><span class="b-label"><b>${title}</b></span><span class="b-sub block">${sub}</span></span>`;
const chev = html`<span class="chev" aria-hidden="true">›</span>`;
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const joinText = (code) => `Join our team on #transformwithST. Open https://alvacy.com/app/#/coach-join and use the team code ${code}`;
// a saved copy has no codes, so the button waits for the refresh
const sendButton = (code, label, cls = '') => !code ? '' : html`<a class="b-btn small auto ${cls}" href="https://wa.me/?text=${encodeURIComponent(joinText(code))}" target="_blank" rel="noopener" aria-label="${label}">Send</a>`;
let board = null; // {rows, d, group} for the coach detail sheet
// Results of a coach's clients: kg of weight and of body fat down since their first reading (clients with 2 readings or more).
function results(clients, reviews) {
  let kg = 0, fat = 0, n = 0;
  clients.forEach((c) => {
    const rs = reviews.filter((r) => r.client_id === c.id);
    const w = firstLast(rs, 'weight'); if (w.n < 2) return;
    n++; kg += w.first - w.last;
    const f = firstLast(rs, 'fat_kg'); if (f.n > 1) fat += f.first - f.last;
  });
  return { n, kg: Math.round(kg * 10) / 10, fat: Math.round(fat * 10) / 10 };
}
const resultText = (x) => (!x.n ? 'No results yet' : `${fmtNum(Math.abs(x.kg))} kg ${x.kg >= 0 ? 'down' : 'up'}${x.fat > 0 ? `, ${fmtNum(x.fat)} kg of it fat` : ''}, across ${plural(x.n, 'client')}`);

async function separateTeams() {
  if (S.me.role !== 'admin') return '';
  let teams;
  try { teams = await api.getTeams(); }
  catch (e) { return html`<h2 class="lab">Separate teams</h2><div class="b-card pad"><p class="b-sub">The other teams could not be loaded: ${e.message}. Reload to try again.</p></div>`; }
  return html`<h2 class="lab">Separate teams</h2>
    <div class="b-card"><div class="b-row">${two('Give another leader their own team', 'Own code, own coaches, own clients. Teams never see each other.')}<button type="button" class="b-btn ghost small auto" data-act="teamNew">+ New</button></div>
      ${teams.filter((t) => t.id !== S.me.team_id).map((t) => html`<div class="b-row">${two(t.name, `${t.join_code ? `Code ${t.join_code}, ` : ''}${t.coaches ? plural(t.coaches, 'coach', 'coaches') : 'no coaches yet'}`)}${sendButton(t.join_code, 'Send the code for ' + t.name, 'ghost')}</div>`)}</div>`;
}
actions.teamNew = () => {
  sheet(html`<h2 class="sheet-title">A new <em>team</em></h2>
    <p class="b-lede">The first coach who joins with its code leads it.</p>
    <form class="stack-sm" data-form="newteam" novalidate><div class="err" data-err role="alert" hidden></div>
      <label class="field"><span>Team name</span><input name="name" type="text" autocomplete="off" maxlength="60"></label>
      <button class="b-btn" type="submit">Create team</button></form>
    <button type="button" class="b-btn ghost" data-act="sheetClose">Close</button>`);
};
forms.newteam = async (form) => {
  const name = form.elements.name.value.trim();
  if (!name) return formError(form, 'Give the team a name first.');
  formError(form, '');
  await busy(form.querySelector('[type=submit]'), async () => {
    const team = await api.createTeam(name);
    S.keepScroll = true; reroute();
    sheet(html`<h2 class="sheet-title">${team.name} is <em>ready</em></h2>
      <p class="b-lede">Send this code to its leader.</p><p class="code">${team.join_code}</p>
      <div class="two"><button type="button" class="b-btn ghost" data-act="copy" data-text="${team.join_code}">Copy</button>${sendButton(team.join_code, 'Send the code on WhatsApp')}</div>
      <button type="button" class="b-btn ghost" data-act="sheetClose">Done</button>`);
  }, (m) => formError(form, 'Could not create the team: ' + m));
};

const nameOf = (p) => (p.id === S.me.id ? 'You' : coachName(p.full_name));

export async function teamView() {
  await S.teamReady;
  const t = S.team;
  const [group, teams] = await Promise.all([myGroup(), separateTeams()]);
  const coaches = group.coaches;
  const leaderOf = new Map(group.uplines.map((u) => [u.coach_id, u.leader_id]));
  const byId = new Map(coaches.map((p) => [p.id, p]));
  const under = (p) => (leaderOf.has(p.id) && byId.has(leaderOf.get(p.id)) ? ', reports to ' + nameOf(byId.get(leaderOf.get(p.id))) : '');
  if (!t || !group.leader) {
    const list = [...coaches].sort((a, b) => (b.id === t?.leader_id) - (a.id === t?.leader_id) || a.full_name.localeCompare(b.full_name));
    return { html: html`<h1 class="b-display">Your <em>team</em>.</h1>
      ${list.length ? html`<div class="b-card">${list.map((p) => html`<div class="b-row">${avatar(p)}${two(nameOf(p), (p.id === t?.leader_id ? 'Team leader' : 'Coach') + under(p))}</div>`)}</div>` : html`<div class="b-card pad"><p class="b-sub">Your account is not in a team yet. Ask your team leader.</p></div>`}
      <p class="b-sub note-line">Your team leader has the team code.</p>${teams}`, opts: { tab: 'team' } };
  }

  const mineOnly = !group.teamLeader; // a leader inside the team: their own group only
  const [d0, shared] = await Promise.all([loadCoach(), mineOnly ? [] : api.getSharedSelfClients()]);
  const inGroup = (id) => id === S.me.id || group.down.has(id);
  const d = mineOnly ? { ...d0, clients: d0.clients.filter((c) => inGroup(c.main_coach_id)) } : d0;
  const now = today(); const weekAgo = addDays(now, -7);
  const rows = coaches.filter((co) => !mineOnly || inGroup(co.id)).map((co) => {
    const clients = d.clients.filter((c) => c.main_coach_id === co.id);
    const ids = new Set(clients.map((c) => c.id));
    const planned = d.reviews.filter((r) => ids.has(r.client_id) && r.status === 'planned');
    return {
      co, clients: clients.filter((c) => c.status !== 'done').length, active: clients.filter((c) => c.status === 'active').length,
      waiting: computeNeeds({ ...d, clients }, S.me).meals,
      due: planned.filter((r) => r.review_date >= now && r.review_date <= addDays(now, 2)),
      overdue: planned.filter((r) => r.review_date < now),
      posts: d.posts.filter((p) => ids.has(p.client_id) && dateOfIso(p.created_at) > weekAgo).length,
      res: results(clients, d.reviews), leader: leaderOf.get(co.id) || null, group: group.down.has(co.id) || co.id === S.me.id,
    };
  }).sort((a, b) => b.waiting.length - a.waiting.length || b.overdue.length - a.overdue.length || a.co.full_name.localeCompare(b.co.full_name));
  board = { rows, d, group, byId };

  const past = d.reviews.filter((r) => r.review_date <= now);
  const onTime = past.length ? Math.round((past.filter((r) => r.status === 'done').length / past.length) * 100) : null;
  const joined = d.clients.filter((c) => c.status === 'active' && c.user_id);
  const posting = joined.filter((c) => new Set(d.posts.filter((p) => p.client_id === c.id && dateOfIso(p.created_at) > weekAgo).map((p) => dateOfIso(p.created_at))).size >= 4).length;
  const pct = joined.length ? Math.round((posting / joined.length) * 100) : null;
  const sharing = new Map(coaches.map((p) => [p.id, p]));

  const total = results(d.clients, d.reviews);
  return { html: html`<h1 class="b-display">Your <em>${mineOnly ? 'group' : 'team'}</em>.</h1>
    ${mineOnly ? html`<p class="b-sub">You and the coaches who report to you. You see their clients' numbers and meals. Body photos stay with each client and their coach.</p>` : ''}
    <div class="b-card">${rows.map((r) => html`<button type="button" class="b-row linkrow coach-row" data-act="teamCoach" data-id="${r.co.id}">${avatar(r.co)}${two(nameOf(r.co), plural(r.clients, 'client') + (r.overdue.length ? `, ${plural(r.overdue.length, 'review')} late` : '') + (r.leader && byId.has(r.leader) ? `, reports to ${nameOf(byId.get(r.leader))}` : ''))}
      ${r.waiting.length ? chip(`${r.waiting.length} waiting`, 'orange') : r.clients ? chip('All answered', 'teal') : ''}</button>`)}</div>
    ${shared.length ? html`<h2 class="lab">Shared with you</h2><div class="b-card">${shared.map((c) => {
    const p = sharing.get(c.user_id);
    return html`<a class="b-row linkrow" href="#/client/${c.id}">${avatar(p || c.full_name)}${two(`${coachName(c.full_name)} shares meals and numbers with you`, 'You can look and cheer, not change')}${chev}</a>`;
  })}</div>` : ''}
    ${mineOnly ? '' : html`<h2 class="lab">Invite a coach to your team</h2>
    <div class="b-card pad code-card"><button type="button" class="code code-btn" data-act="copy" data-text="${t.join_code || ''}" aria-label="Copy team code ${t.join_code || ''}" ${t.join_code ? '' : 'disabled'}>${t.join_code || '...'}</button>${sendButton(t.join_code, 'Send the team code on WhatsApp')}</div>
    <p class="b-sub note-line">Tap the code to copy it.</p>`}
    <h2 class="lab">How the ${mineOnly ? 'group' : 'team'} is doing</h2>
    <div class="tiles"><div class="b-card tile"><span class="tile-v b-num">${onTime === null ? '-' : onTime + '%'}</span><span class="b-sub">Reviews on time</span></div><div class="b-card tile"><span class="tile-v b-num">${pct === null ? '-' : pct + '%'}</span><span class="b-sub">Clients posting 4 or more days this week</span></div></div>
    <div class="b-card pad"><p class="b-label"><b>Results</b></p><p class="b-sub">${resultText(total)}. Counted from each client's first and latest reading, app or book.</p></div>
    ${mineOnly ? '' : teams}`, opts: { tab: 'team' } };
}

actions.teamCoach = (el) => {
  const r = board.rows.find((x) => x.co.id === el.dataset.id);
  const byId = new Map(board.d.clients.map((c) => [c.id, c]));
  const late = [...r.overdue, ...r.due];
  sheet(html`<h2 class="sheet-title">${nameOf(r.co)}</h2>
    <p class="b-sub">${plural(r.active, 'active client')}, ${plural(r.posts, 'post')} in the last 7 days, ${plural(r.overdue.length, 'review')} late, ${r.due.length} due soon</p>
    <p class="b-sub"><b>Results:</b> ${resultText(r.res)}</p>
    ${board.group.teamLeader && r.co.id !== S.team?.leader_id ? reportsTo(r) : ''}
    ${r.waiting.length ? html`<h3 class="lab">Meals waiting</h3><div class="b-card">${r.waiting.slice(0, 8).map(({ client, post }) => {
    const days = daysBetween(dateOfIso(post.created_at), today());
    return html`<a class="b-row linkrow" href="#/post/${post.id}">${two(client.full_name, `${post.slot || 'Meal'}, ${days <= 0 ? 'today' : days === 1 ? 'yesterday' : days + ' days ago'}`)}${chev}</a>`;
  })}</div>` : ''}
    ${late.length ? html`<h3 class="lab">Reviews</h3><div class="b-card">${late.map((x) => {
    const c = byId.get(x.client_id);
    return html`<a class="b-row linkrow" href="#/client/${c.id}/reviews">${two(c.full_name, `${reviewLabel(c, x, board.d.reviews.filter((y) => y.client_id === c.id))}, ${x.review_date < today() ? 'was due ' : ''}${fmtDate(x.review_date)}`)}${chev}</a>`;
  })}</div>` : ''}
    ${r.co.id !== S.me.id && r.co.phone ? html`<a class="b-btn ghost" href="${waLink(r.co.phone)}" target="_blank" rel="noopener">WhatsApp ${firstName(r.co.full_name)}</a>` : ''}
    <button type="button" class="b-btn ghost" data-act="sheetClose">Close</button>`);
};

// The team leader (or admin) sets who a coach reports to; that leader then sees the coach's clients.
function reportsTo(r) {
  const options = board.group.coaches.filter((p) => p.id !== r.co.id && !below(r.co.id).has(p.id));
  return html`<form class="stack-sm" data-form="upline" data-id="${r.co.id}" novalidate><div class="err" data-err role="alert" hidden></div>
    <label class="field"><span>Reports to</span><select name="leader"><option value="">${nameOf(board.byId.get(S.team?.leader_id) || { id: '', full_name: 'the team leader' })} (team leader)</option>
      ${options.filter((p) => p.id !== S.team?.leader_id).map((p) => html`<option value="${p.id}" ${r.leader === p.id ? raw('selected') : ''}>${nameOf(p)}</option>`)}</select></label>
    <p class="b-sub">That leader then sees ${firstName(r.co.full_name)}'s clients: numbers and meals, not body photos.</p>
    <button class="b-btn ghost" type="submit">Save</button></form>`;
}
// everyone under a coach, so nobody can be made to report to their own group
function below(id) {
  const out = new Set(); let wave = [id];
  const ups = board.rows.map((x) => ({ coach_id: x.co.id, leader_id: x.leader })).filter((u) => u.leader);
  for (let i = 0; i < 12 && wave.length; i++) { wave = ups.filter((u) => wave.includes(u.leader_id) && !out.has(u.coach_id)).map((u) => u.coach_id); wave.forEach((x) => out.add(x)); }
  return out;
}
forms.upline = async (form) => {
  const leader = form.elements.leader.value || null;
  await busy(form.querySelector('[type=submit]'), async () => {
    await api.setUpline(form.dataset.id, leader);
    form.closest('.sheet-panel').querySelector('[data-act="sheetClose"]').click();
    S.keepScroll = true; reroute();
  }, (m) => formError(form, 'Not saved: ' + m));
};
