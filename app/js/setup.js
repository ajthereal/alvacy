/* setup.js - steps 2 and 3 after joining: put the app on the home screen, then reminders.
   #/setup is step 2, #/setup?reminders is step 3 (so the phone's back button works).
   inAppBrowser() and inAppCard() are also used on the invite page. */
import { html, icon, toast, busy, coachName, errMsg } from './util.js?v=2';
import * as api from './api.js?v=2';
import { S, actions, navigate } from './shell.js?v=2';
import { pushState, enablePush, isIOS, standalone } from './push.js?v=2';
import { isLifestyle, planMode } from './plan.js?v=2';
import { sticker } from './art.js?v=2';

export const inAppBrowser = () => /FBAN|FBAV|Instagram|WhatsApp|Line\/|MicroMessenger|; wv\)/i.test(navigator.userAgent);
export const inAppCard = () => html`<div class="warn-card stack-sm in-app"><p><b>Open this in ${isIOS() ? 'Safari' : 'Chrome'} first.</b> Inside WhatsApp or Instagram the app cannot be saved to your phone. Use the menu at the top or bottom, then "Open in ${isIOS() ? 'Safari' : 'browser'}".</p>
  <button type="button" class="pill" data-act="copy" data-text="${location.href}">Copy the link</button></div>`;

let installEvent = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; });
const reminding = () => location.hash.includes('?reminders');
const bar = (n) => html`<div class="steps-bar" role="img" aria-label="Step ${n} of 3">${[1, 2, 3].map((i) => html`<span class="${i <= n ? 'on' : ''}"></span>`)}</div>`;
const flow = (content) => ({ html: content, opts: { flow: true }, after: () => { const top = document.querySelector('.b-top'); if (top) top.style.display = 'none'; } });

export async function setupView() {
  if (reminding() || standalone()) return reminders();
  return homeScreen();
}
function stepRow(n, title, sub, mark) {
  return html`<li class="b-row"><span class="step-n" aria-hidden="true">${n}</span><span class="grow"><span class="row-t block">${title}</span><span class="b-sub block">${sub}</span></span><span class="step-ic" aria-hidden="true">${mark}</span></li>`;
}
function homeScreen() {
  const ios = isIOS();
  const t = html`<span class="t-mark">t.</span>`;
  const rows = ios
    ? [['Tap Share', 'At the bottom of Safari', icon('share')], ['Add to Home Screen', 'Scroll down a little to find it', icon('plusbox')], ['Open Transform from there', 'Look for the t. icon', t]]
    : [['Open the browser menu', 'The three dots at the top of Chrome', html`<b>⋮</b>`], ['Add to Home screen', 'Or "Install app"', icon('plusbox')], ['Open Transform from there', 'Look for the t. icon', t]];
  return flow(html`${bar(2)}
    <div class="phone-art" aria-hidden="true">${[0, 1, 2, 3, 4, 5].map((i) => (i === 4 ? html`<span class="t-mark">t.</span>` : html`<span></span>`))}</div>
    <h1 class="b-display flow-title">Keep your plan on your <em>home screen</em>.</h1>
    <p class="b-lede pull">Then your coach's replies and reminders can reach you.</p>
    ${inAppBrowser() ? inAppCard() : ''}
    ${installEvent ? html`<button type="button" class="b-btn" data-act="install">Add it to my phone</button>` : html`<ol class="b-card">${rows.map((r, i) => stepRow(i + 1, ...r))}</ol>`}
    <p class="b-sub center">You may need to sign in once more when you open it from your home screen.</p>
    <button type="button" class="b-btn ${installEvent ? 'ghost' : ''}" data-act="setupNext">I have done it</button>
    <button type="button" class="text-btn" data-act="setupNext">Do this later</button>`);
}
async function reminders() {
  const c = S.client;
  let name = 'your coach';
  try { name = coachName((await api.getProfiles([c.main_coach_id]))[0]?.full_name); } catch (e) { console.warn(e); }
  const st = await pushState().catch((e) => ({ kind: 'unsupported', on: false, err: errMsg(e) }));
  const times = [['Breakfast', '07:00'], ['Lunch', '12:00'], ...(planMode(c) === 'program' && !isLifestyle(c) ? [['TrimShake', '17:00']] : [])];
  const blocked = {
    'ios-hint': 'Reminders work once you open Transform from your home screen. Do that first, then turn them on from the card on Today.',
    unsupported: 'This browser cannot show reminders. Open the app in Safari or Chrome on your phone to turn them on.',
    blocked: "Notifications are blocked for this app. Allow them in your phone's settings, then turn them on from your profile.",
  }[st.kind];
  return flow(html`${bar(3)}
    <div class="sticker-trio">${sticker('water', 84, -8)}${sticker('clean_plate', 96, 4)}${sticker('proud', 84, 10)}</div>
    <h1 class="b-display flow-title">Shall we <em>remind you</em>?</h1>
    <p class="b-lede pull">${times.length === 3 ? 'Three' : 'Two'} short nudges a day, and a message when ${name} replies.</p>
    <ul class="b-card">${times.map(([t, at]) => html`<li class="b-row"><span class="grow"><span class="row-t block">${t}</span><span class="b-sub block">${at}</span></span>${st.on ? html`<span class="b-chip teal">On</span>` : ''}</li>`)}</ul>
    ${blocked ? html`<p class="warn-card">${blocked}</p>` : ''}
    <div class="err" data-err role="alert" hidden></div>
    ${blocked || st.on ? html`<a class="b-btn" href="#/today">Go to my day</a>` : html`<button type="button" class="b-btn" data-act="setupPush">Turn on reminders</button>
    <a class="text-btn" href="#/today">Not now</a>`}`);
}
actions.setupNext = () => navigate('#/setup?reminders');
actions.install = async () => {
  const e = installEvent; installEvent = null;
  e.prompt();
  const choice = await e.userChoice;
  if (choice.outcome === 'accepted') toast('Added. Open it from your home screen.');
  navigate('#/setup?reminders');
};
actions.setupPush = async (el) => {
  await busy(el, async () => { await enablePush(); toast('Reminders are on'); navigate('#/today'); },
    (m) => { const box = document.querySelector('[data-err]'); box.textContent = `Reminders were not turned on: ${m} You can try again, or later from your profile.`; box.hidden = false; });
};
