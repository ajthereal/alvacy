/* shell.js - app state, the page frame (header + content + tab bar), bottom sheets, and the action registries
   that views fill in. Views never touch each other directly; they import from here.
   S                  {me, client, team, nav, route, keepScroll, dirty, typed}
                      S.client: a customer's record; a coach's own record or null (set by the router)
   actions[name](el, ev)  data-act    inputs[name](el, ev)  data-on    forms[name](form, ev)  data-form
   isCoach()  ownTab(customerTab) -> 'me' for a coach    setView(content, {tab, flow, wide})  loadingView()
   setDirty(key, on)  mark unsaved work (photo, draft) so an app update never reloads over it; setDirty(key, false) when saved
   avatar(nameOrProfile, cls '' | 'sm' | 'lg' | 'xl')   sync; await api.faceUrls(profiles) first to get the photo
   sheet(content, {label, onClose}) -> {el, close}      any button with data-act="sheetClose" closes it
   confirmSheet({title, text, yes, no, danger}) -> Promise<boolean>
   back(href, label)  errorCard(msg)  navigate(hash)  reroute() (same page, keep S.keepScroll = true to stay in place)
   chip(label, cls)  lede(first, rest)  esc
   rememberCoach(profile)  rememberedCoach() -> {name, phone} | null   (for the sign-in help)
   Built-in actions: reload, goto (data-to), copy (data-text), sheetClose */
import { html, str, esc, icon, initials, raw, toast } from './util.js?v=4';
import { faceUrl } from './api.js?v=4';

export const S = { me: null, client: null, team: null, nav: 0, route: '', prev: '', keepScroll: false, dirty: new Set(), typed: false };
export const actions = {};
export const inputs = {};
export const forms = {};
export const isCoach = () => S.me && (S.me.role === 'coach' || S.me.role === 'admin');
export const ownTab = (customerTab) => (isCoach() ? 'me' : customerTab);
export function setDirty(key, on = true) { if (on) S.dirty.add(key); else S.dirty.delete(key); }

export const TABS = {
  client: [
    { id: 'today', label: 'Today', href: '#/today', icon: 'today' },
    { id: 'meals', label: 'Meals', href: '#/meals', icon: 'plate' },
    { id: 'log', label: 'Log something', act: 'logSheet', icon: 'plus' },
    { id: 'progress', label: 'Progress', href: '#/progress', icon: 'progress' },
    { id: 'coach', label: 'Coach', href: '#/coach', icon: 'coach' },
  ],
  coach: [
    { id: 'home', label: 'Needs you', href: '#/home', icon: 'needs' },
    { id: 'clients', label: 'Clients', href: '#/clients', icon: 'clients' },
    { id: 'me', label: 'Me', href: '#/me', icon: 'me' },
    { id: 'team', label: 'Team', href: '#/team', icon: 'team' },
  ],
};

export function avatar(who, cls = '') {
  const name = typeof who === 'string' ? who : who?.full_name;
  const url = typeof who === 'string' ? '' : faceUrl(who?.avatar_path);
  return html`<span class="face ${cls}" aria-hidden="true">${initials(name)}${url ? html`<img src="${url}" alt="">` : ''}</span>`;
}

function header() {
  const me = S.me;
  const right = me ? html`<a class="top-av" href="#/profile" aria-label="Your profile">${avatar(me)}</a>` : '';
  return html`<header class="b-top"><a class="b-mark" href="${me ? (isCoach() ? '#/home' : '#/today') : '#/login'}">#transformwithST</a>${right}</header>`;
}
function tabBar(tabs, on) {
  return html`<nav class="b-tabs" aria-label="Main" style="grid-template-columns:repeat(${tabs.length},minmax(0,1fr))">${tabs.map((t) => (t.act
    ? html`<button type="button" class="b-tab plus" data-act="${t.act}" aria-label="${t.label}" aria-haspopup="dialog"><span>${icon(t.icon)}</span></button>`
    : html`<a class="b-tab ${on === t.id ? 'on' : ''}" href="${t.href}" ${on === t.id ? raw('aria-current="page"') : ''}>${icon(t.icon)}<span>${t.label}</span></a>`))}</nav>`;
}

// Replace the whole page. opts: {tab, flow (hide tab bar), wide}
export function setView(content, opts = {}) {
  const root = document.getElementById('root');
  const tabs = S.me && !opts.flow ? (isCoach() ? TABS.coach : TABS.client) : null;
  root.className = (opts.flow ? 'is-flow ' : '') + (opts.wide ? 'is-wide ' : '') + (tabs ? 'has-tabs' : '');
  root.innerHTML = str(html`${header()}<main class="wrap ${opts.wide ? 'wide' : ''}" id="main">${content}</main>${tabs ? tabBar(tabs, opts.tab) : ''}`);
  if (!S.keepScroll) window.scrollTo(0, 0);
  S.keepScroll = false;
  S.typed = false;
}
export function loadingView() {
  const m = document.getElementById('main');
  if (m) m.innerHTML = '<div class="boot"><span class="spin"></span></div>';
}

// ---------- Bottom sheet ----------
let open = null;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select, textarea, summary, [tabindex="0"]';
export function sheet(content, { label = '', onClose } = {}) {
  open?.close();
  const opener = document.activeElement;
  const scrollY = window.scrollY;
  const el = document.createElement('div');
  el.className = 'sheet-wrap';
  el.innerHTML = str(html`<div class="sheet-panel" role="dialog" aria-modal="true" aria-label="${label}" tabindex="-1">${content}</div>`);
  const panel = el.firstElementChild;
  if (!label) { const h = panel.querySelector('h1, h2, h3'); if (h) panel.setAttribute('aria-label', h.textContent.trim()); }
  const onKey = (ev) => {
    if (ev.key === 'Escape') { ev.preventDefault(); me.close(); return; }
    if (ev.key !== 'Tab') return;
    const list = [...panel.querySelectorAll(FOCUSABLE)].filter((x) => x.offsetParent !== null);
    if (!list.length) { ev.preventDefault(); return; }
    const first = list[0], last = list[list.length - 1];
    if (ev.shiftKey && (document.activeElement === first || document.activeElement === panel)) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
  };
  const openedAt = location.hash;
  // reroute() fires hashchange on the same address; only a real move closes the sheet
  const onHash = () => { if (location.hash !== openedAt) me.close(); };
  const me = {
    el: panel,
    close() {
      if (open !== me) return;
      open = null;
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('hashchange', onHash);
      el.remove();
      document.body.classList.remove('sheet-open');
      document.body.style.top = '';
      window.scrollTo(0, scrollY);
      if (opener?.isConnected) opener.focus();
      onClose?.();
    },
  };
  me.close = me.close.bind(me);
  el.addEventListener('click', (ev) => { if (ev.target === el || ev.target.closest('[data-act="sheetClose"]')) me.close(); });
  document.body.appendChild(el);
  document.body.style.top = `-${scrollY}px`;
  document.body.classList.add('sheet-open');
  document.addEventListener('keydown', onKey);
  window.addEventListener('hashchange', onHash);
  open = me;
  panel.focus();
  return me;
}
actions.sheetClose = () => {};
// for a saved form: reroute() alone leaves its sheet open
export const closeSheet = () => open?.close();
export function confirmSheet({ title, text = '', yes = 'Yes', no = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    let answer = false;
    const s = sheet(html`<h2 class="sheet-title">${title}</h2>${text ? html`<p class="b-lede">${text}</p>` : ''}
      <button type="button" class="b-btn ${danger ? 'danger' : ''}" data-yes>${yes}</button>
      <button type="button" class="b-btn ghost" data-act="sheetClose">${no}</button>`, { onClose: () => resolve(answer) });
    s.el.querySelector('[data-yes]').addEventListener('click', () => { answer = true; s.close(); });
  });
}

export const back = (href, label = 'Back') => html`<a class="back" href="${href}">${icon('back')}<span>${label}</span></a>`;
export const errorCard = (msg) => html`<div class="b-card pad err-card"><p class="b-label"><b>This did not load.</b></p><p class="b-sub">${msg}</p><button class="b-btn ghost" data-act="reload" style="margin-top:12px">Try again</button></div>`;
export function navigate(hash) { if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = hash; }
export const reroute = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
actions.reload = () => reroute();
actions.goto = (el) => navigate(el.dataset.to);
actions.copy = async (el) => {
  const text = el.dataset.text;
  try { await navigator.clipboard.writeText(text); toast('Copied'); }
  catch (e) {
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (_) { /* ignore */ }
    ta.remove();
    toast(ok ? 'Copied' : 'Could not copy. Press and hold the text to copy it.', ok ? 'ok' : 'error');
  }
};

export function rememberCoach(profile) {
  if (!profile?.full_name) return;
  try { localStorage.setItem('st_coach', JSON.stringify({ name: profile.full_name, phone: profile.phone || '' })); } catch (e) { /* private mode */ }
}
export function rememberedCoach() {
  try { return JSON.parse(localStorage.getItem('st_coach')); } catch (e) { return null; }
}

// Section helpers used by many views
export const chip = (label, cls = '') => html`<span class="b-chip ${cls}">${label}</span>`;
export const lede = (first, rest) => html`<p class="b-lede"><b>${first}</b> ${rest}</p>`;
export { esc };
