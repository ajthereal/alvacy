/* auth.js - login, invite join, coach sign-up, profile/settings, and loading the signed-in session. */
import { html, raw, busy, formError, toast, errMsg, resizeImage, waLink, coachName } from './util.js?v=5';
import * as api from './api.js?v=5';
import { S, actions, inputs, forms, isCoach, navigate, lede, back, avatar, sheet, reroute, rememberedCoach, setDirty } from './shell.js?v=5';
import { pushSwitchRow, dropThisDevice } from './push.js?v=5';
import { inAppBrowser, inAppCard } from './setup.js?v=5';

// Profile and own record are asked for together (and, for a coach, the client list). S changes in one go, so a
// screen already showing saved data never sees a half loaded person. S.teamReady settles when S.team is in.
const ROLE = 'st_role'; // last role on this phone, only to skip a request a customer does not need
export async function loadSession() {
  const u = await api.currentUser();
  if (!u) {
    // still on the phone means the login could not be renewed, not that they signed out
    if (api.storedUser()) throw new Error('Your sign in could not be renewed. Check your internet connection and try again.');
    S.me = S.client = S.team = null; return null;
  }
  const record = api.getClientByUser(u.id);
  record.catch(() => {});
  let role = '';
  try { role = localStorage.getItem(ROLE); } catch (e) { /* private mode */ }
  if (role !== 'client' && /^#?\/?(home|clients|team)?$/.test(location.hash)) api.getClients().catch(() => {}); // the screen reports it
  const me = await api.getProfile(u.id);
  if (!me) throw new Error('You are signed in, but your profile was not found. Ask your coach to check your account.');
  try { localStorage.setItem(ROLE, me.role); } catch (e) { /* private mode */ }
  let client = null;
  if (me.role === 'client') {
    client = await record;
    if (!client) throw new Error('Your account is not linked to a coaching profile yet. Ask your coach for a new invite link.');
  } else {
    try { const mine = await record; client = mine?.is_self ? mine : null; } catch (e) { console.warn(e); } // #/me asks again
  }
  const team = me.role !== 'client' && me.team_id ? api.getTeam(me.team_id).catch((e) => { console.warn(e); return null; }) : null;
  const same = S.me?.id === me.id;
  S.me = me; S.client = client; S.team = same ? S.team : null;
  S.teamReady = Promise.resolve(team).then((t) => { if (S.me?.id === me.id) S.team = t; });
  return me;
}
export const home = () => (isCoach() ? '#/home' : '#/today');

const field = (label, name, type = 'text', extra = '', hint = '') => html`<label class="field"><span>${label}</span><input name="${name}" type="${type}" ${raw(extra)} required>${hint ? html`<span>${hint}</span>` : ''}</label>`;
const passwordField = (label, extra, hint = '') => html`<div class="field"><span><label for="pw">${label}</label></span><div class="pw"><input id="pw" name="password" type="password" ${raw(extra)} required ${hint ? raw('aria-describedby="pwhint"') : ''}><button type="button" class="pw-eye" data-act="showPw" aria-pressed="false" aria-label="Show password">Show</button></div>${hint ? html`<span id="pwhint">${hint}</span>` : ''}</div>`;
actions.showPw = (el) => {
  const input = el.previousElementSibling; const show = input.type === 'password';
  input.type = show ? 'text' : 'password'; el.textContent = show ? 'Hide' : 'Show';
  el.setAttribute('aria-pressed', String(show)); el.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
};

export function loginView() {
  return { html: html`
    <h1 class="b-display">Welcome <em>back</em>.</h1>
    ${lede('Sign in to see your plan.', 'Use the email and password you chose when you joined.')}
    <form class="stack" data-form="login" novalidate>
      <div class="err" data-err hidden></div>
      ${field('Email', 'email', 'email', 'autocomplete="username" inputmode="email" autocapitalize="none"')}
      ${passwordField('Password', 'autocomplete="current-password"')}
      <button class="b-btn" type="submit">Sign in</button>
    </form>
    <button type="button" class="text-btn" data-act="loginHelp">Forgot your password?</button>
    <div class="b-card pad stack-sm">
      <p class="b-label"><b>I have an invite link</b></p>
      <p class="b-sub">Your coach sent you a link that starts with alvacy.com/app. Open that link on this phone to create your account.</p>
    </div>
    <a class="b-btn ghost" href="#/coach-join">I'm a coach, join with a team code</a>`, opts: {} };
}
actions.loginHelp = () => {
  const coach = rememberedCoach();
  const name = coach ? coachName(coach.name) : 'your coach';
  const wa = coach?.phone ? waLink(coach.phone, `Hi ${name}, I forgot my password for the Transform app. Can you set a new one for me?`) : '';
  sheet(html`<h2 class="sheet-title">Forgot your <em>password</em>?</h2>
    <p class="b-lede">Ask ${name} to set a new one for you. Then sign in here with it.</p>
    ${wa ? html`<a class="b-btn" href="${wa}" target="_blank" rel="noopener">Ask on WhatsApp</a>` : html`<p class="b-sub">Coaches: ask your team leader.</p>`}
    <button type="button" class="b-btn ghost quiet" data-act="sheetClose">Close</button>`, { label: 'Forgot your password' });
};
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
    ${lede('Your plan, in one calm place.', 'Follow your plan and show your coach your progress.')}
    ${inAppBrowser() ? inAppCard() : ''}
    <ul class="b-card tick-list">
      <li class="b-row">${'✓'}<span>Photograph your meals, no calorie counting</span></li>
      <li class="b-row">${'✓'}<span>Watch your numbers move after each review</span></li>
      <li class="b-row">${'✓'}<span>Get replies from your coach, not a bot</span></li>
    </ul>
    <form class="stack" data-form="join" data-token="${token}" novalidate>
      <div class="err" data-err hidden></div>
      <label class="check"><input type="checkbox" name="consent"><span>My coach and helper coaches can see my numbers, photos and posts. I can ask to delete everything at any time.</span></label>
      ${field('Email', 'email', 'email', 'autocomplete="username" inputmode="email" autocapitalize="none"')}
      ${passwordField('Choose a password', 'autocomplete="new-password" minlength="8"', 'At least 8 characters.')}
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
    toast('Welcome. Your account is ready.');
    navigate('#/setup');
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
      ${passwordField('Choose a password', 'autocomplete="new-password" minlength="8"', 'At least 8 characters.')}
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

let face = null; // {blob, url, error} while a new profile photo is not saved yet
export async function profileView() {
  await S.teamReady;
  const me = S.me;
  const pushRow = await pushSwitchRow();
  return { html: html`
    ${back(home(), 'Back')}
    <h1 class="b-display flow-title">Your <em>profile</em></h1>
    <div class="b-card pad face-row">${face ? html`<span class="face xl"><img src="${face.url}" alt=""></span>` : avatar(me, 'xl')}
      <div class="grow stack-sm"><label class="b-btn ghost small file-btn">${me.avatar_path ? 'Change photo' : 'Add your photo'}<input class="vh" type="file" accept="image/*" data-on="faceFile"></label>
      ${face?.error ? html`<button type="button" class="b-btn small" data-act="faceRetry">Try the upload again</button>` : ''}</div></div>
    ${face?.error ? html`<div class="err" role="alert">${face.error}</div>` : ''}
    <form class="stack" data-form="profile" novalidate>
      <div class="err" data-err hidden></div>
      <label class="field"><span>Name</span><input name="full_name" value="${me.full_name || ''}" required autocomplete="name"></label>
      <label class="field"><span>Phone (WhatsApp)</span><input name="phone" type="tel" value="${me.phone || ''}" inputmode="tel" autocomplete="tel"></label>
      <button class="b-btn" type="submit">Save</button>
    </form>
    ${pushRow}
    <p class="b-sub center">Signed in as a ${isCoach() ? 'coach' : 'client'}${S.team ? ' in ' + S.team.name : ''}.</p>
    <button class="b-btn ghost" data-act="logout">Log out</button>`, opts: { tab: null } };
}
async function sendFace() {
  try {
    face.error = '';
    S.me = await api.uploadAvatar(face.blob) || S.me;
    URL.revokeObjectURL(face.url); face = null; setDirty('face', false);
    toast('Photo saved');
  } catch (e) { console.error(e); face.error = errMsg(e).replace(/ Try again\.$/, '') + ' Your photo is still here.'; }
  S.keepScroll = true; reroute();
}
inputs.faceFile = async (el) => {
  const file = el.files?.[0]; el.value = ''; if (!file) return;
  await busy(el.closest('label'), async () => {
    const blob = await resizeImage(file, { max: 512, quality: 0.8, square: true });
    if (face) URL.revokeObjectURL(face.url);
    face = { blob, url: URL.createObjectURL(blob), error: '' };
    setDirty('face');
    await sendFace();
  });
};
actions.faceRetry = async (el) => { await busy(el, sendFace); };
forms.profile = async (form) => {
  const full_name = form.full_name.value.trim();
  if (!full_name) return formError(form, 'Your name cannot be empty.');
  formError(form, '');
  await busy(form.querySelector('[type=submit]'), async () => {
    S.me = await api.updateProfile(S.me.id, { full_name, phone: form.phone.value.trim() }) || S.me;
    toast('Saved');
    navigate(home());
  }, (m) => formError(form, `Could not save: ${m} Your changes are still here.`));
};
actions.logout = async (el) => {
  await busy(el, async () => {
    await dropThisDevice();
    const was = { me: S.me, client: S.client, team: S.team };
    S.me = S.client = S.team = null;
    face = null; S.dirty.clear();
    try { await api.signOut(); } catch (e) { Object.assign(S, was); throw e; }
    navigate('#/login');
  }, (m) => toast('You are still signed in: ' + m, 'error'));
};
