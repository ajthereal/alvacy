/* push.js - Web Push: service worker registration, the Notifications switch (profile) and the
   prompt card on Today / Needs you. In ?mock=1 the browser parts are simulated with localStorage. */
import { html, toast, errMsg } from './util.js?v=4';
import * as api from './api.js?v=4';
import { S, actions, reroute, isCoach } from './shell.js?v=4';

export const VAPID_PUBLIC = 'BIS7JOM7hq2-JyO9S_Fg-m5LH6HE9ojscAXKztWFOKaFdLZGHbN272zDCvfMpPE-kjPwfuXXbL0DmTXkkpnFX_w';
const DISMISS = 'st_push_card_dismissed';
export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const standalone = () => window.navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches;
const mockIOS = () => api.MOCK && new URLSearchParams(location.search).get('ios') === '1';
const ls = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }, del: (k) => { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } } };

export async function registerSW() {
  if (api.MOCK || !('serviceWorker' in navigator)) return;
  try { await navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' }); }
  catch (e) { console.error('Service worker failed:', e); }
}

// -> {kind: 'ok' | 'ios-hint' | 'unsupported' | 'blocked', on: bool}
export async function pushState() {
  if (api.MOCK) {
    if (mockIOS()) return { kind: 'ios-hint', on: false };
    return { kind: ls.get('mock_push_denied') ? 'blocked' : 'ok', on: ls.get('mock_push') === '1' };
  }
  if (isIOS() && !standalone()) return { kind: 'ios-hint', on: false };
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return { kind: 'unsupported', on: false };
  if (Notification.permission === 'denied') return { kind: 'blocked', on: false };
  let on = false;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg && await reg.pushManager.getSubscription();
    if (sub) { const mine = await api.myPushSubs(); on = mine.some((r) => r.endpoint === sub.endpoint); }
  } catch (e) { console.warn(e); }
  return { kind: 'ok', on };
}
const b64ToU8 = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };

export async function enablePush() {
  if (api.MOCK) { ls.set('mock_push', '1'); return; }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications were not allowed. To turn them on, allow notifications for this app in your phone or browser settings.');
  // .ready never settles if the service worker failed to install, so give up after 10 seconds with a reason
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((_, rej) => setTimeout(() => rej(new Error('The notification service on this phone did not start. Close the app, open it again and try once more.')), 10000))]);
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(VAPID_PUBLIC) });
  const j = sub.toJSON();
  await api.savePushSub({ endpoint: j.endpoint, keys: j.keys });
}
export async function disablePush() {
  if (api.MOCK) { ls.del('mock_push'); return; }
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg && await reg.pushManager.getSubscription();
  if (sub) { const ep = sub.endpoint; try { await api.removePushSub(ep); } finally { await sub.unsubscribe(); } }
}
// Called before signing out so the next person on this phone does not receive this user's messages.
export async function dropThisDevice() {
  try { if (!api.MOCK) await disablePush(); } catch (e) { console.warn('Could not remove this phone from notifications:', e); }
}

// A saved screen never waits for the server here (only a phone with notifications set up has to ask it): after
// a moment the answer is null, and the refresh brings the real one.
export function quickPushState() {
  const state = pushState();
  return api.isSaved() ? Promise.race([state, new Promise((resolve) => setTimeout(() => resolve(null), 150))]) : state;
}

// A dismissed card comes back after 7 days, at most 3 times.
function dismissed() {
  const v = ls.get(DISMISS); if (!v) return { n: 0, at: 0 };
  try { const o = JSON.parse(v); if (o && typeof o === 'object') return o; } catch (e) { /* older value */ }
  return { n: 1, at: 0 };
}
const hidden = () => { const d = dismissed(); return d.n > 3 || (d.n > 0 && Date.now() - d.at < 7 * 86400000); };

// The prompt card. Returns '' when nothing should be shown.
export async function pushCard() {
  if (hidden()) return '';
  let st; try { st = await quickPushState(); } catch (e) { console.warn(e); return ''; }
  if (!st || st.on || st.kind === 'unsupported' || st.kind === 'blocked') return '';
  const body = st.kind === 'ios-hint'
    ? html`<p class="b-sub">On iPhone this only works after you add the app to your Home Screen. Tap Share, then Add to Home Screen, and open the app from there.</p><div class="two"><button class="b-btn ghost" data-act="pushDismiss">Got it</button></div>`
    : html`<div class="two"><button class="b-btn" data-act="pushOn">Turn on</button><button class="b-btn ghost" data-act="pushDismiss">Not now</button></div>`;
  return html`<div class="b-card pad stack-sm push-card"><p class="b-label"><b>${isCoach() ? 'Turn on notifications so you see client posts and replies' : "Turn on notifications for meal reminders and your coach's replies"}</b></p>${body}</div>`;
}
actions.pushDismiss = () => { ls.set(DISMISS, JSON.stringify({ n: dismissed().n + 1, at: Date.now() })); S.keepScroll = true; reroute(); };
actions.pushOn = async (el) => {
  const { busy } = await import('./util.js?v=4');
  await busy(el, async () => { await enablePush(); toast('Notifications are on'); S.keepScroll = true; reroute(); });
};

// Row for the profile screen.
export async function pushSwitchRow() {
  const st = await pushState().catch((e) => ({ kind: 'unsupported', on: false, err: errMsg(e) }));
  if (st.kind === 'ios-hint') return html`<div class="b-card"><div class="b-row"><span class="grow"><span class="b-label">Notifications</span><span class="b-sub block">On iPhone, notifications only work after you add this app to your Home Screen. Tap Share, then Add to Home Screen, and open the app from there.</span></span></div></div>`;
  if (st.kind === 'unsupported') return html`<div class="b-card"><div class="b-row"><span class="grow"><span class="b-label">Notifications</span><span class="b-sub block">This browser does not support notifications. Try Safari or Chrome on your phone.</span></span></div></div>`;
  if (st.kind === 'blocked') return html`<div class="b-card"><div class="b-row"><span class="grow"><span class="b-label">Notifications</span><span class="b-sub block">Notifications are blocked for this app. Allow them in your phone or browser settings, then come back here.</span></span></div></div>`;
  return html`<div class="b-card"><button class="b-row switch-row" data-act="pushToggle" role="switch" aria-checked="${st.on}"><span class="grow"><span class="b-label">Notifications</span><span class="b-sub block">${isCoach() ? (st.on ? 'On. You will see replies and new posts on this phone.' : 'Off. Turn on to see replies and new posts.') : (st.on ? 'On. You will get meal reminders and coach replies on this phone.' : 'Off. Turn on to get meal reminders and coach replies.')}</span></span><span class="sw ${st.on ? 'on' : ''}"><i></i></span></button></div>`;
}
actions.pushToggle = async (el) => {
  const { busy } = await import('./util.js?v=4');
  const on = el.getAttribute('aria-checked') === 'true';
  await busy(el, async () => { if (on) await disablePush(); else await enablePush(); toast(on ? 'Notifications are off' : 'Notifications are on'); S.keepScroll = true; reroute(); });
};
