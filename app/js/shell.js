/* shell.js - app state, the page frame (header + content + tab bar), and the action registries that
   views fill in. Views never touch each other directly; they import from here. */
import { html, str, esc, icon, initials, raw } from './util.js';

export const S = { me: null, client: null, team: null, nav: 0, route: '' };
export const actions = {};   // data-act="name"      -> click handlers (el, event)
export const inputs = {};    // data-on="name"       -> input/change handlers (el, event)
export const forms = {};     // data-form="name"     -> submit handlers (form, event)
export const isCoach = () => S.me && (S.me.role === 'coach' || S.me.role === 'admin');

export const TABS = {
  client: [
    { id: 'today', label: 'Today', href: '#/today', icon: 'today' },
    { id: 'progress', label: 'Progress', href: '#/progress', icon: 'progress' },
    { id: 'meals', label: 'Meals', href: '#/meals', icon: 'meals' },
    { id: 'coach', label: 'Coach', href: '#/coach', icon: 'coach' },
  ],
  coach: [
    { id: 'home', label: 'Needs you', href: '#/home', icon: 'needs' },
    { id: 'clients', label: 'Clients', href: '#/clients', icon: 'clients' },
    { id: 'review', label: 'Review', href: '#/review', icon: 'review' },
    { id: 'team', label: 'Team', href: '#/team', icon: 'team' },
  ],
};

export function avatar(name, cls = '') { return html`<span class="face ${cls}" aria-hidden="true">${initials(name)}</span>`; }

function header() {
  const me = S.me;
  const right = me
    ? html`<a class="top-av" href="#/profile" aria-label="Your profile">${avatar(me.full_name)}</a>`
    : '';
  return html`<header class="b-top"><a class="b-mark" href="${me ? (isCoach() ? '#/home' : '#/today') : '#/login'}">#transformwithST</a>${right}</header>`;
}

// Replace the whole page. opts: {tab, flow (hide tab bar), wide, print}
export function setView(content, opts = {}) {
  const root = document.getElementById('root');
  const tabs = S.me && !opts.flow ? (isCoach() ? TABS.coach : TABS.client) : null;
  const bar = tabs ? html`<nav class="b-tabs" aria-label="Main">${tabs.map((t) => html`<a class="b-tab ${opts.tab === t.id ? 'on' : ''}" href="${t.href}" ${opts.tab === t.id ? raw('aria-current="page"') : ''}>${icon(t.icon)}<span>${t.label}</span></a>`)}</nav>` : '';
  root.className = (opts.flow ? 'is-flow ' : '') + (opts.wide ? 'is-wide ' : '') + (tabs ? 'has-tabs' : '');
  root.innerHTML = str(html`${header()}<main class="wrap ${opts.wide ? 'wide' : ''}" id="main">${content}</main>${bar}`);
  if (!S.keepScroll) window.scrollTo(0, 0);
  S.keepScroll = false;
}
export function loadingView() {
  const m = document.getElementById('main');
  if (m) m.innerHTML = '<div class="boot"><span class="spin"></span></div>';
}
export const back = (href, label = 'Back') => html`<a class="back" href="${href}">${icon('back')}<span>${label}</span></a>`;
export const errorCard = (msg) => html`<div class="b-card pad err-card"><p class="b-label"><b>This did not load.</b></p><p class="b-sub">${msg}</p><button class="b-btn ghost" data-act="reload" style="margin-top:12px">Try again</button></div>`;
export function navigate(hash) { if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = hash; }
export const reroute = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
actions.reload = () => reroute();
actions.goto = (el) => navigate(el.dataset.to);
actions.copy = async (el) => {
  const text = el.dataset.text;
  try { await navigator.clipboard.writeText(text); (await import('./util.js')).toast('Copied'); }
  catch (e) {
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (_) { /* ignore */ }
    ta.remove();
    (await import('./util.js')).toast(ok ? 'Copied' : 'Could not copy. Press and hold the link to copy it.', ok ? 'ok' : 'error');
  }
};
// Section helpers used by many views
export const chip = (label, cls = '') => html`<span class="b-chip ${cls}">${label}</span>`;
export const lede = (first, rest) => html`<p class="b-lede"><b>${first}</b> ${rest}</p>`;
export { esc };
