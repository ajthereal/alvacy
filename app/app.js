/* app.js - entry point: starts the backend, loads the session, runs the hash router and wires the
   delegated click / input / submit handlers that every view uses (data-act, data-on, data-form). */
import { html, toast, errMsg } from './js/util.js';
import * as api from './js/api.js';
import { S, actions, inputs, forms, setView, loadingView, errorCard, isCoach, navigate } from './js/shell.js';
import * as auth from './js/auth.js';
import * as client from './js/client.js';
import * as coach from './js/coach.js';
import { reviewView } from './js/review.js';
import { postView } from './js/shared.js';
import * as push from './js/push.js';
import { challengeView, lifestyleView } from './js/extras.js';
import { compareView } from './js/compare.js';

// [pattern, who can open it ('public' | 'client' | 'coach' | 'any'), handler]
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
  [/^\/self-check$/, 'client', client.selfCheckView],
  [/^\/compare$/, 'client', () => compareView({})],
  [/^\/home$/, 'coach', coach.homeView],
  [/^\/clients$/, 'coach', coach.clientsView],
  [/^\/clients\/new$/, 'coach', coach.newClientView],
  [/^\/review$/, 'coach', coach.reviewTabView],
  [/^\/team$/, 'coach', coach.teamView],
  [/^\/client\/([^/]+)$/, 'coach', (m) => coach.clientView({ id: m[1] })],
  [/^\/client\/([^/]+)\/plan$/, 'coach', (m) => coach.planView({ id: m[1] })],
  [/^\/client\/([^/]+)\/compare$/, 'coach', (m) => compareView({ id: m[1] })],
  [/^\/client\/([^/]+)\/challenge$/, 'coach', (m) => challengeView({ id: m[1] })],
  [/^\/client\/([^/]+)\/lifestyle$/, 'coach', (m) => lifestyleView({ id: m[1] })],
  [/^\/client\/([^/]+)\/sheet$/, 'coach', (m) => coach.sheetView({ id: m[1] })],
  [/^\/client\/([^/]+)\/review\/([^/]+)$/, 'coach', (m) => reviewView({ id: m[1], rid: m[2] })],
];

async function route() {
  const token = ++S.nav;
  const path = (location.hash || '#/').slice(1).split('?')[0] || '/';
  S.route = path;
  if (api.initError && !S.me) { setView(errorCard(api.initError)); return; }
  const found = ROUTES.find(([re]) => re.test(path));
  const home = auth.home();
  if (path === '/' || !found) { navigate(S.me ? home : '#/login'); return; }
  const [re, who, handler] = found;
  const m = path.match(re);
  if (!S.me && who !== 'public') { navigate('#/login'); return; }
  if (S.me && who === 'public') { navigate(home); return; }
  if ((who === 'client' && isCoach()) || (who === 'coach' && !isCoach())) { navigate(home); return; }
  if (!document.getElementById('main')) setView('');
  loadingView();
  try {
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
root.addEventListener('input', onInput);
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
  await api.initBackend();
  push.registerSW();
  if (api.sb) {
    try { await auth.loadSession(); }
    catch (e) { console.error(e); toast(errMsg(e), 'error'); }
    api.sb.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT' && S.me) { S.me = S.client = S.team = null; toast('You were signed out. Please sign in again.', 'error'); navigate('#/login'); }
    });
  }
  route();
})();
