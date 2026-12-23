/* auth.js - login, invite join, coach sign-up, profile/settings, and loading the signed-in session. */
import { html, raw, busy, formError, toast, errMsg } from './util.js';
import * as api from './api.js';
import { S, actions, forms, isCoach, navigate, lede, back } from './shell.js';
import { pushSwitchRow, dropThisDevice } from './push.js';

export async function loadSession() {
  const u = await api.currentUser();
  if (!u) { S.me = S.client = S.team = null; return null; }
  const me = await api.getProfile(u.id);
  if (!me) throw new Error('You are signed in, but your profile was not found. Ask your coach to check your account.');
  S.me = me; S.client = null; S.team = null;
  if (me.role === 'client') {
    S.client = await api.getClientByUser(u.id);
    if (!S.client) throw new Error('Your account is not linked to a coaching profile yet. Ask your coach for a new invite link.');
  } else if (me.team_id) {
    try { S.team = await api.getTeam(me.team_id); } catch (e) { console.warn(e); }
  }
  return me;
}
export const home = () => (isCoach() ? '#/home' : '#/today');

const field = (label, name, type = 'text', extra = '', hint = '') => html`<label class="field"><span>${label}</span><input name="${name}" type="${type}" ${raw(extra)} required>${hint ? html`<span>${hint}</span>` : ''}</label>`;

export function loginView() {
  return { html: html`
    <h1 class="b-display">Welcome <em>back</em>.</h1>
    ${lede('Sign in to see your plan.', 'Use the email and password you chose when you joined.')}
    <form class="stack" data-form="login" novalidate>
      <div class="err" data-err hidden></div>
      ${field('Email', 'email', 'email', 'autocomplete="username" inputmode="email" autocapitalize="none"')}
      ${field('Password', 'password', 'password', 'autocomplete="current-password"')}
      <button class="b-btn" type="submit">Sign in</button>
    </form>
    <div class="b-card pad stack-sm">
      <p class="b-label"><b>I have an invite link</b></p>
      <p class="b-sub">Your coach sent you a link that starts with alvacy.com/app. Open that link on this phone to create your account.</p>
    </div>
    <a class="b-btn ghost" href="#/coach-join">I'm a coach, join with a team code</a>`, opts: {} };
}
forms.login = async (form) => {
  const email = form.email.value.trim(), password = form.password.value;
  if (!email || !password) return formError(form, 'Enter your email and your password.');
  formError(form, '');
  await busy(form.querySelector('[type=submit]'), async () => {
    await api.signIn(email, password);
    await loadSession();
    navigate(home());
  }, (m) => formError(form, m));
};

export async function joinView({ token }) {
  const info = await api.account({ action: 'invite_info', invite_token: token });
  return { html: html`
    <h1 class="b-display">Coach ${info.coach_name} <em>invited</em> you, ${info.client_name}.</h1>
    ${lede('Your 90 days, in one calm place.', 'Follow your plan and show your coach your progress.')}
    <ul class="b-card tick-list">
      <li class="b-row">${'✓'}<span>Photograph your meals, no calorie counting</span></li>
      <li class="b-row">${'✓'}<span>Watch your numbers move after each review</span></li>
      <li class="b-row">${'✓'}<span>Get replies from your coach, not a bot</span></li>
    </ul>
    <form class="stack" data-form="join" data-token="${token}" novalidate>
      <div class="err" data-err hidden></div>
      <label class="check"><input type="checkbox" name="consent"><span>My coach and helper coaches can see my numbers, photos and posts. I can ask to delete everything at any time.</span></label>
      ${field('Email', 'email', 'email', 'autocomplete="username" inputmode="email" autocapitalize="none"')}
      ${field('Choose a password', 'password', 'password', 'autocomplete="new-password" minlength="8"', 'At least 8 characters.')}
      <button class="b-btn" type="submit">Create account</button>
    </form>
    <a class="b-btn ghost" href="#/login">I already have an account</a>`, opts: {} };
}
forms.join = async (form) => {
  const email = form.email.value.trim(), password = form.password.value;
  if (!form.consent.checked) return formError(form, 'Please tick the box to agree that your coaches can see your numbers, photos and posts.');
  if (!email) return formError(form, 'Enter your email.');
  if (password.length < 8) return formError(form, 'Choose a password with at least 8 characters.');
  formError(form, '');
  await busy(form.querySelector('[type=submit]'), async () => {
    await api.account({ action: 'claim_client', invite_token: form.dataset.token, email, password, consent: true });
    await api.signIn(email, password);
    await loadSession();
    toast('Welcome! Your account is ready.');
    navigate(home());
  }, (m) => formError(form, m));
};

export function coachJoinView() {
  return { html: html`
    <h1 class="b-display">Join your <em>team</em>.</h1>
    ${lede('Coaches sign up with a team code.', 'Your team leader can give you the code.')}
    <form class="stack" data-form="coachjoin" novalidate>
      <div class="err" data-err hidden></div>
      ${field('Team code', 'join_code', 'text', 'autocapitalize="none" autocomplete="off" placeholder="e.g. teamaj26"')}
      ${field('Full name', 'full_name', 'text', 'autocomplete="name"')}
      ${field('Phone (WhatsApp)', 'phone', 'tel', 'autocomplete="tel" inputmode="tel" placeholder="0812..."')}
      ${field('Email', 'email', 'email', 'autocomplete="username" inputmode="email" autocapitalize="none"')}
      ${field('Choose a password', 'password', 'password', 'autocomplete="new-password" minlength="8"', 'At least 8 characters.')}
      <button class="b-btn" type="submit">Create coach account</button>
    </form>
    <a class="b-btn ghost" href="#/login">Back to sign in</a>`, opts: {} };
}
forms.coachjoin = async (form) => {
  const v = (n) => form[n].value.trim();
  if (!v('join_code') || !v('full_name') || !v('email')) return formError(form, 'Fill in the team code, your name and your email.');
  if (form.password.value.length < 8) return formError(form, 'Choose a password with at least 8 characters.');
  formError(form, '');
  await busy(form.querySelector('[type=submit]'), async () => {
    await api.account({ action: 'register_coach', join_code: v('join_code'), full_name: v('full_name'), email: v('email'), password: form.password.value, phone: v('phone') });
    await api.signIn(v('email'), form.password.value);
    await loadSession();
    toast('Welcome to the team.');
    navigate(home());
  }, (m) => formError(form, m));
};

export async function profileView() {
  const me = S.me;
  const pushRow = await pushSwitchRow();
  return { html: html`
    ${back(home(), 'Back')}
    <h1 class="b-title">Your <em>profile</em></h1>
    <form class="stack" data-form="profile" novalidate>
      <div class="err" data-err hidden></div>
      <label class="field"><span>Name</span><input name="full_name" value="${me.full_name || ''}" required autocomplete="name"></label>
      <label class="field"><span>Phone (WhatsApp)</span><input name="phone" type="tel" value="${me.phone || ''}" inputmode="tel"></label>
      <button class="b-btn" type="submit">Save</button>
    </form>
    ${pushRow}
    <p class="b-sub center">Signed in as ${me.role}${S.team ? ' in ' + S.team.name : ''}.</p>
    <button class="b-btn ghost" data-act="logout">Log out</button>`, opts: { tab: null } };
}
forms.profile = async (form) => {
  const full_name = form.full_name.value.trim();
  if (!full_name) return formError(form, 'Your name cannot be empty.');
  formError(form, '');
  await busy(form.querySelector('[type=submit]'), async () => {
    S.me = await api.updateProfile(S.me.id, { full_name, phone: form.phone.value.trim() }) || S.me;
    toast('Saved');
    navigate(home());
  }, (m) => formError(form, 'Could not save: ' + m));
};
actions.logout = async (el) => {
  await busy(el, async () => { await dropThisDevice(); await api.signOut(); S.me = S.client = S.team = null; navigate('#/login'); });
};
