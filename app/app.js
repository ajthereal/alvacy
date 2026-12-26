/* app.js - entry point: starts the backend, loads the session, runs the hash router, wires the delegated
   click / input / submit handlers that every view uses (data-act, data-on, data-form), and moves phones to a
   new release (version.json against the ?v=N this file was loaded with; no ?v means development, no check).
   A view is async (match) -> {html, opts, after?}. Route guards: public, client, coach, any, own
   (own = a customer, or a coach who has started their own tracking; other coaches are sent to #/me/start). */
import { html, toast, clearToasts, errMsg } from './js/util.js?v=3';
import * as api from './js/api.js?v=3';
import { S, actions, inputs, forms, setView, loadingView, errorCard, isCoach, navigate, rememberCoach } from './js/shell.js?v=3';
import * as auth from './js/auth.js?v=3';
import * as client from './js/client.js?v=3';
import * as coach from './js/coach.js?v=3';
import { reviewView, ownCheckView } from './js/review.js?v=3';
import { postView } from './js/shared.js?v=3';
import * as push from './js/push.js?v=3';
import { challengeView, lifestyleView } from './js/extras.js?v=3';
import { compareView } from './js/compare.js?v=3';
import { meView, meNumbersView, meMealsView, meStartView } from './js/me.js?v=3';
import { setupView } from './js/setup.js?v=3';
import { openLogSheet, weighView, readingsView } from './js/log.js?v=3';
import { teamView } from './js/team.js?v=3';
import { guideView, planPageView } from './js/guide.js?v=3';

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
  [/^\/client\/([^/]+)\/review\/([^/]+)$/, 'coach', (m) => reviewView({ id: m[1], rid: m[2] })],
];
const MOVED = { '/review': '#/clients' };

// ----- new releases -----
const VERSION = Number(new URL(import.meta.url).searchParams.get('v')) || 0;
let newer = 0, lastCheck = 0;
const typingNow = () => !!document.activeElement?.matches?.('input, textarea, select, [contenteditable="true"]');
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
    if (v > VERSION) { newer = v; takeUpdate(false); }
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
  await api.faceUrls([S.me]);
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

async function route() {
  const token = ++S.nav;
  const path = (location.hash || '#/').slice(1).split('?')[0] || '/';
  const samePage = path === S.route && S.keepScroll;
  if (path !== S.route && S.route && takeUpdate(true)) return;
  if (path !== S.route) { S.prev = S.route; clearToasts(); } // prev lets a post go back where you came from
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
  try {
    await prepare(who);
    if (token !== S.nav) return;
    if (who === 'own' && !S.client) { navigate('#/me/start'); return; }
    const v = await handler(m);
    if (token !== S.nav) return; // user already moved on
    setView(v.html, v.opts || {});
    v.after?.();
  } catch (e) {
    if (token !== S.nav) return;
    console.error(e);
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
// a profile photo that fails to load leaves the initials showing
root.addEventListener('error', (ev) => { if (ev.target.matches?.('.face img')) ev.target.remove(); }, true);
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
    try { await auth.loadSession(); }
    catch (e) { console.error(e); toast(errMsg(e), 'error'); }
    api.sb.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT' && S.me && !api.signingOut) { S.me = S.client = S.team = null; toast('You were signed out. Please sign in again.', 'error'); navigate('#/login'); }
    });
  }
  route();
})();
