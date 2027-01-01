/* app.js - entry point: starts the backend, loads the session, runs the hash router, wires the delegated
   click / input / submit handlers that every view uses (data-act, data-on, data-form), and moves phones to a
   new release (version.json against the ?v=N this file was loaded with; no ?v means development, no check).
   Screens without forms (SAVED) open with the copy kept on the phone, then refresh quietly: the screen is built
   again with fresh data and swapped in only if something changed and nothing is being typed or sent.
   A view is async (match) -> {html, opts, after?}. Route guards: public, client, coach, any, own
   (own = a customer, or a coach who has started their own tracking; other coaches are sent to #/me/start). */
import { html, toast, clearToasts, errMsg } from './js/util.js?v=6';
import * as api from './js/api.js?v=6';
import { S, actions, inputs, forms, setView, loadingView, errorCard, isCoach, navigate, rememberCoach, plain, setSync, hydrate } from './js/shell.js?v=6';
import * as auth from './js/auth.js?v=6';
import * as client from './js/client.js?v=6';
import * as coach from './js/coach.js?v=6';
import { reviewView, ownCheckView } from './js/review.js?v=6';
import { postView } from './js/shared.js?v=6';
import * as push from './js/push.js?v=6';
import { challengeView, lifestyleView } from './js/extras.js?v=6';
import { compareView } from './js/compare.js?v=6';
import { meView, meNumbersView, meMealsView, meStartView } from './js/me.js?v=6';
import { setupView } from './js/setup.js?v=6';
import { openLogSheet, weighView, readingsView } from './js/log.js?v=6';
import { teamView } from './js/team.js?v=6';
import { bookView } from './js/book.js?v=6';
import { guideView, planPageView } from './js/guide.js?v=6';

// screens for a coach's own record; a coach without one starts it first
const ownRecord = (view) => { if (S.client) return view(); location.replace('#/me/start'); return { html: '' }; };

// [pattern, guard, handler]
const ROUTES = [
  [/^\/login$/, 'public', auth.loginView],
  [/^\/join\/([^/]+)$/, 'public', (m) => auth.joinView({ token: m[1] })],
  [/^\/coach-join$/, 'public', auth.coachJoinView],
  [/^\/profile$/, 'any', auth.profileView],
  [/^\/post\/([^/]+)$/, 'any', (m) => postView({ id: m[1] })],
  [/^\/today$/, 'client', client.todayView],
  [/^\/progress$/, 'client', client.progressView],
  [/^\/meals$/, 'client', client.mealsView],
  [/^\/coach$/, 'client', client.coachTabView],
  [/^\/compare$/, 'client', () => compareView({})],
  [/^\/setup$/, 'client', setupView],
  [/^\/plan$/, 'client', planPageView],
  [/^\/guide$/, 'own', guideView],
  [/^\/weigh$/, 'own', weighView],
  [/^\/readings$/, 'own', readingsView],
  [/^\/self-check$/, 'own', client.selfCheckView],
  [/^\/home$/, 'coach', coach.homeView],
  [/^\/clients$/, 'coach', coach.clientsView],
  [/^\/clients\/new$/, 'coach', coach.newClientView],
  [/^\/team$/, 'coach', teamView],
  [/^\/me$/, 'coach', meView],
  [/^\/me\/numbers$/, 'coach', meNumbersView],
  [/^\/me\/meals$/, 'coach', meMealsView],
  [/^\/me\/start$/, 'coach', meStartView],
  [/^\/me\/check(?:\/([^/]+))?$/, 'coach', (m) => ownRecord(() => ownCheckView({ rid: m[1] }))],
  [/^\/me\/compare$/, 'coach', () => ownRecord(() => compareView({ own: true }))],
  [/^\/client\/([^/]+?)(?:\/(week|numbers|reviews|setup))?$/, 'coach', (m) => coach.clientView({ id: m[1], tab: m[2] || 'week' })],
  [/^\/client\/([^/]+)\/plan$/, 'coach', (m) => coach.planView({ id: m[1] })],
  [/^\/client\/([^/]+)\/compare$/, 'coach', (m) => compareView({ id: m[1] })],
  [/^\/client\/([^/]+)\/challenge$/, 'coach', (m) => challengeView({ id: m[1] })],
  [/^\/client\/([^/]+)\/lifestyle$/, 'coach', (m) => lifestyleView({ id: m[1] })],
  [/^\/client\/([^/]+)\/sheet$/, 'coach', (m) => coach.sheetView({ id: m[1] })],
  [/^\/client\/([^/]+)\/book$/, 'coach', (m) => bookView({ id: m[1] })],
  [/^\/client\/([^/]+)\/review\/([^/]+)$/, 'coach', (m) => reviewView({ id: m[1], rid: m[2] })],
];
const MOVED = { '/review': '#/clients' };
// only screens that never put stored values into a form may open with saved data
const SAVED = /^\/(home|clients|today|progress|meals|me|me\/numbers|me\/meals|team)$/;
window.__started = true; // index.html: every module arrived, no need to clear the files
try { sessionStorage.removeItem('st_healed'); } catch (e) { /* private mode */ }

// ----- new releases -----
const VERSION = Number(new URL(import.meta.url).searchParams.get('v')) || 0;
let newer = 0, lastCheck = 0;
const typingNow = () => !!document.activeElement?.matches?.('input, textarea, select, [contenteditable="true"]');
// Ask the service worker for a message back; null if it does not answer.
function ask(sw, msg, ms) {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(null), ms);
    channel.port1.onmessage = (ev) => { clearTimeout(timer); resolve(ev.data); };
    sw.postMessage(msg, [channel.port2]);
  });
}
// The page is served from the phone, so a reload only helps once the new release is stored (or, without the
// service worker, once the server really hands out the new index.html).
async function releaseReady(v) {
  const sw = navigator.serviceWorker?.controller;
  if (sw && await ask(sw, { type: 'ping' }, 2000)) return !!(await ask(sw, { type: 'release', v }, 60000))?.ok;
  const res = await fetch(new URL('index.html?t=' + Date.now(), import.meta.url), { cache: 'no-store' });
  return res.ok && (await res.text()).includes(`src="app.js?v=${v}"`);
}
// Reloads once per new version, and never over unsaved work. atNav: the person is leaving the page anyway.
function takeUpdate(atNav) {
  if (!newer || S.dirty.size) return false;
  if (!atNav && (S.typed || typingNow() || document.querySelector('.sheet-wrap'))) return false;
  try {
    if (sessionStorage.getItem('st_reloaded_' + newer)) return false;
    sessionStorage.setItem('st_reloaded_' + newer, '1');
  } catch (e) { return false; } // without the guard a reload could loop
  location.reload();
  return true;
}
async function checkUpdate() {
  if (!VERSION || Date.now() - lastCheck < 60000) return;
  lastCheck = Date.now();
  try {
    const res = await fetch(new URL('version.json?t=' + Date.now(), import.meta.url), { cache: 'no-store' });
    if (!res.ok) return;
    const v = Number((await res.json()).v);
    if (v > VERSION && await releaseReady(v)) { newer = v; takeUpdate(false); }
  } catch (e) { console.warn('Could not check for a new version:', e); }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  checkUpdate();
  takeUpdate(false);
});

let coachRemembered = false;
async function prepare(who) {
  if (!S.me) return;
  if (isCoach()) {
    try {
      const mine = await api.getMyClient(S.me.id);
      S.client = mine?.is_self ? mine : null;
    } catch (e) {
      if (who === 'own') throw e;
      console.warn(e); S.client = null;
    }
  } else if (S.client && !coachRemembered) {
    coachRemembered = true;
    api.getProfiles([S.client.main_coach_id]).then((p) => rememberCoach(p[0])).catch((e) => { coachRemembered = false; console.warn(e); });
  }
}

// ----- saved screens -----
let unverified = false; // S still comes from the saved copy
let verifying = null;
function verify() {
  if (!unverified) return null;
  verifying ||= (async () => {
    let me, stamp;
    do { stamp = api.stamp(); me = await auth.loadSession(); } while (me && stamp !== api.stamp()); // something was saved meanwhile
    unverified = false;
    if (!me) navigate('#/login');
    await S.teamReady;
  })().finally(() => { verifying = null; });
  return verifying;
}
let job = 0;       // the newest refresh; older ones stop
const busyNow = () => !!(S.dirty.size || S.typed || typingNow() || api.writing() || document.querySelector('.sheet-wrap, [data-busy]'));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const MARKS = ['data-key', 'data-act', 'data-post', 'data-kind', 'data-m', 'data-s', 'data-id', 'href', 'name'];
function focusMark() {
  const el = document.activeElement;
  if (!el?.closest?.('#main')) return '';
  return MARKS.filter((a) => el.hasAttribute(a)).map((a) => `[${a}="${CSS.escape(el.getAttribute(a))}"]`).join('');
}
// Builds the current screen again from fresh data. false: something happened meanwhile, try again.
async function rebuild() {
  const nav = S.nav, stamp = api.stamp();
  const [re, who, handler] = ROUTES.find(([x]) => x.test(S.route));
  await prepare(who);
  const v = await handler(S.route.match(re));
  if (nav !== S.nav) return true;
  if (busyNow() || stamp !== api.stamp()) return false;
  if (plain(String(v.html)) !== plain(S.html)) {
    const mark = focusMark();
    S.keepScroll = true;
    setView(v.html, v.opts || {});
    v.after?.();
    if (mark) document.querySelector('#main ' + mark)?.focus({ preventScroll: true });
  }
  return true;
}
// fresh: the requests behind the saved values on screen
async function refresh(fresh) {
  const mine = ++job, nav = S.nav;
  const current = () => mine === job && nav === S.nav;
  let timer;
  setSync({ busy: true });
  try {
    if (navigator.onLine === false) { verify()?.catch(() => {}); throw new Error('You are offline.'); }
    await Promise.race([Promise.all([verify(), ...fresh]),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('The server did not answer in time. Check your internet connection and try again.')), 20000); })]);
    while (current()) {
      if (!busyNow() && await rebuild()) break;
      setSync(); // the data is in; only waiting for the person to finish
      await wait(400);
    }
    if (current()) { setSync(); hydrate(); } // hydrate: photos that could not load before
  } catch (e) {
    console.warn('Could not refresh:', e);
    api.forget();
    if (current()) setSync({ error: errMsg(e) });
  } finally { clearTimeout(timer); }
}
actions.syncRetry = () => refresh([]);
window.addEventListener('online', () => { if (document.querySelector('.sync-fail')) refresh([]); });

async function route() {
  const token = ++S.nav;
  const path = (location.hash || '#/').slice(1).split('?')[0] || '/';
  const samePage = path === S.route && S.keepScroll;
  if (path !== S.route && S.route && takeUpdate(true)) return;
  if (path !== S.route) { S.prev = S.route; clearToasts(); setSync(); } // prev lets a post go back where you came from
  S.route = path;
  if (api.initError && !S.me) { setView(errorCard(api.initError)); return; }
  const found = ROUTES.find(([re]) => re.test(path));
  const home = auth.home();
  if (MOVED[path] && S.me) { navigate(isCoach() ? MOVED[path] : home); return; }
  if (path === '/' || !found) { navigate(S.me ? home : '#/login'); return; }
  const [re, who, handler] = found;
  const m = path.match(re);
  if (!S.me && who !== 'public') { navigate('#/login'); return; }
  if (S.me && who === 'public') { navigate(home); return; }
  if ((who === 'client' && isCoach()) || (who === 'coach' && !isCoach())) { navigate(home); return; }
  if (!document.getElementById('main')) setView('');
  if (!samePage) loadingView();
  const saving = SAVED.test(path);
  api.setLanding(saving);
  if (saving && S.me && api.canSave()) api.openSaved(); else api.closeSaved();
  try {
    if (!saving) await verify(); // forms never start from a saved copy
    await prepare(who);
    if (token !== S.nav) return;
    if (who === 'own' && !S.client) { navigate('#/me/start'); return; }
    const v = await handler(m);
    if (token !== S.nav) return; // user already moved on
    const fresh = api.closeSaved();
    setView(v.html, v.opts || {});
    v.after?.();
    if (fresh.length || (saving && unverified)) refresh(fresh); else setSync();
  } catch (e) {
    if (token !== S.nav) return;
    api.closeSaved();
    console.error(e);
    if (samePage && document.querySelector('.sync-fail')) { toast(errMsg(e), 'error'); return; } // keep the saved screen
    setView(errorCard(errMsg(e)), { tab: null });
  }
}
actions.logSheet = () => openLogSheet();

// ----- delegated events -----
const root = document;
root.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el || el.disabled || el.dataset.busy) return;
  const fn = actions[el.dataset.act];
  if (!fn) return;
  if (el.tagName === 'A') ev.preventDefault();
  Promise.resolve(fn(el, ev)).catch((e) => { console.error(e); toast(errMsg(e), 'error'); });
});
function onInput(ev) {
  const el = ev.target.closest?.('[data-on]'); if (!el) return;
  const isFile = el.type === 'file';
  if ((ev.type === 'input') === isFile) return; // files react to "change", everything else to "input"
  const fn = inputs[el.dataset.on];
  if (fn) Promise.resolve(fn(el, ev)).catch((e) => { console.error(e); toast(errMsg(e), 'error'); });
}
root.addEventListener('input', (ev) => { if (ev.target.closest?.('#root')) S.typed = true; });
root.addEventListener('input', onInput);
// a profile photo that fails to load leaves the initials showing; a meal or body photo (offline, say) a calm box
root.addEventListener('error', (ev) => {
  const img = ev.target;
  if (img.matches?.('.face img')) return img.remove();
  if (!img.matches?.('img[data-photo]')) return;
  const box = Object.assign(document.createElement('div'), { className: 'noimg gone ' + img.className });
  Object.assign(box.dataset, { photo: img.dataset.photo, alt: img.alt });
  box.setAttribute('role', 'img'); box.setAttribute('aria-label', img.alt);
  img.replaceWith(box);
}, true);
root.addEventListener('change', onInput);
root.addEventListener('submit', (ev) => {
  const form = ev.target.closest('form[data-form]'); if (!form) return;
  ev.preventDefault();
  const fn = forms[form.dataset.form];
  if (fn) Promise.resolve(fn(form, ev)).catch((e) => { console.error(e); toast(errMsg(e), 'error'); });
});
window.addEventListener('hashchange', route);

// ----- start -----
(async function start() {
  checkUpdate();
  await api.initBackend();
  push.registerSW();
  if (api.sb) {
    api.sb.auth.onAuthStateChange((event) => {
      if (event !== 'SIGNED_OUT' || api.signingOut) return;
      api.wipeSaved();
      unverified = false; job++;
      if (S.me) { S.me = S.client = S.team = null; setSync(); toast('You were signed out. Please sign in again.', 'error'); navigate('#/login'); }
    });
    try {
      // open straight from the saved copy when the first screen allows it
      const path = location.hash.slice(1).split('?')[0];
      const user = api.storedUser();
      if (user && (path === '' || path === '/' || SAVED.test(path)) && await api.hasSaved('profile:' + user.id)) {
        await api.loadLinks();
        api.openSaved();
        await auth.loadSession();
        unverified = true;
      } else {
        await auth.loadSession();
        await api.loadLinks();
      }
    } catch (e) { api.closeSaved(); console.error(e); toast(errMsg(e), 'error'); }
  }
  route();
})();
