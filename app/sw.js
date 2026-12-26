/* sw.js - service worker for #transformwithST (scope /app/): Web Push, and the app's files kept on the phone.
   - index.html comes from the phone at once, then a newer one is looked for in the background.
   - A release is every file index.html names with ?v=N. It is stored whole (cache transform-rN) and only then
     does its index.html replace the old one, so files of two releases are never mixed. The release before it is
     kept for a screen that is still open.
   - Fonts never change under the same name. Icons are refreshed in the background.
   - version.json, other sites (Supabase) and anything but a plain 200 answer are never stored.
   Messages from the page: {type: 'ping'} -> {pong}, {type: 'release', v} -> {ok} (store release v now). */
const SHELL = 'transform-shell';
const STATIC = 'transform-static';
const bucket = (v) => 'transform-r' + v;
const INDEX = '/app/index.html';
const ICONS = /^\/app\/(icon\.svg|icon-192\.png|icon-512\.png|apple-touch-icon\.png)$/;

const usable = (res) => res.status === 200 && res.type === 'basic' && !res.redirected;
const versionOf = (html) => Number(html.match(/src="app\.js\?v=(\d+)"/)?.[1]) || 0;
const filesOf = (html) => [...html.matchAll(/(?:src|href)="([^"?:]+\.(?:js|css))\?v=(\d+)"/g)].map((m) => new URL(`${m[1]}?v=${m[2]}`, self.registration.scope).href);
async function serverVersion() {
  const res = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
  return Number((await res.json()).v);
}
async function savedIndex() {
  const res = await (await caches.open(SHELL)).match(INDEX);
  if (!res) return null;
  const html = await res.clone().text();
  return { res, html, v: versionOf(html) };
}
async function complete({ html, v }) {
  const have = new Set((await (await caches.open(bucket(v))).keys()).map((r) => r.url));
  return !!v && filesOf(html).every((url) => have.has(url));
}

// Stores the server's release. want: the version the page saw in version.json.
async function store(want) {
  // the query gets past a CDN that still holds the old page
  const res = await fetch('index.html?t=' + Date.now(), { cache: 'no-store' });
  if (!usable(res)) throw new Error('index.html did not load');
  const html = await res.clone().text();
  const v = versionOf(html);
  if (!v || (want && v !== want)) throw new Error('index.html is not version ' + want + ' yet');
  const old = await savedIndex().catch(() => null);
  if (old?.v === v && await complete(old).catch(() => false)) return;
  const files = await Promise.all(filesOf(html).map(async (url) => {
    const file = await fetch(url, { cache: 'no-cache' });
    if (!usable(file)) throw new Error(url + ' did not load');
    return [url, file];
  }));
  // still the same release after the last file arrived, so none of them belongs to another one
  if (await serverVersion() !== v) throw new Error('A newer release appeared while loading');
  try {
    const into = await caches.open(bucket(v));
    await Promise.all(files.map(([url, file]) => into.put(url, file)));
    await (await caches.open(SHELL)).put(INDEX, res);
    const keep = [bucket(v), bucket(old?.v)];
    await Promise.all((await caches.keys()).filter((n) => n.startsWith('transform-r') && !keep.includes(n)).map((n) => caches.delete(n)));
    await quietly(storeFonts(v));
  } catch (e) {
    // no room, or the storage is broken: forget the old page so the next load comes from the network
    console.warn('Release not stored:', e);
    await caches.delete(SHELL);
  }
}
// the everyday (latin) fonts too, so the next opening has them even without a connection
async function storeFonts(v) {
  const css = await (await (await caches.open(bucket(v))).match(new URL('app.css?v=' + v, self.registration.scope).href)).text();
  const into = await caches.open(STATIC);
  await Promise.all([...css.matchAll(/url\("(fonts\/[a-z]+-latin-\d[^"]*)"\)/g)].map(async (m) => {
    if (!await into.match(new URL(m[1], self.registration.scope).href)) await into.add(new URL(m[1], self.registration.scope).href);
  }));
}
let storing = Promise.resolve();
const release = (want) => (storing = storing.catch(() => {}).then(() => store(want)));
const quietly = (p) => p.catch((e) => console.warn(e));

self.addEventListener('install', (event) => event.waitUntil(quietly(release()).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('message', (event) => {
  const port = event.ports[0];
  if (!port) return;
  if (event.data?.type === 'ping') port.postMessage({ pong: true });
  if (event.data?.type === 'release') {
    event.waitUntil(release(event.data.v).then(() => port.postMessage({ ok: true }), (e) => port.postMessage({ ok: false, reason: e.message })));
  }
});

const network = (req) => fetch(new Request(req.url, { cache: 'no-cache', credentials: 'same-origin', redirect: req.mode === 'navigate' ? 'manual' : 'follow' }));
async function fromNetwork(req) {
  try { return await network(req); } catch (e) {
    const hit = await caches.match(req.mode === 'navigate' ? INDEX : req.url).catch(() => null);
    if (hit) return hit;
    return fetch(req);
  }
}
async function page(event) {
  try {
    const saved = await savedIndex();
    if (saved && await complete(saved)) {
      event.waitUntil(quietly(release()));
      return saved.res;
    }
  } catch (e) { console.warn(e); }
  event.waitUntil(quietly(release()));
  return fromNetwork(event.request);
}
async function add(name, v, url, res) {
  if (v && await serverVersion() !== v) return; // an old address now serves a newer file
  await (await caches.open(name)).put(url, res);
}
// ?v=N files, fonts and icons: from the phone first. A missing one is fetched and added.
async function fromPhone(event, url) {
  const req = event.request;
  const v = Number(url.searchParams.get('v')) || 0;
  const name = v ? bucket(v) : STATIC;
  let hit = null;
  try { hit = await (await caches.open(name)).match(req.url); } catch (e) { console.warn(e); }
  if (hit) {
    if (ICONS.test(url.pathname)) event.waitUntil(quietly(network(req).then((res) => (usable(res) ? add(name, 0, req.url, res) : null))));
    return hit;
  }
  const res = await fromNetwork(req);
  if (usable(res)) event.waitUntil(quietly(add(name, v, req.url, res.clone())));
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith('/app/') || req.cache === 'no-store') return;
  if (url.pathname === '/app/version.json') return;
  if (req.mode === 'navigate' && (url.pathname === '/app/' || url.pathname === INDEX)) event.respondWith(page(event));
  else if (/^\d+$/.test(url.searchParams.get('v') || '') || url.pathname.startsWith('/app/fonts/') || ICONS.test(url.pathname)) event.respondWith(fromPhone(event, url));
  else event.respondWith(fromNetwork(req));
});

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { body: event.data ? event.data.text() : '' }; }
  const title = d.title || '#transformwithST';
  event.waitUntil(self.registration.showNotification(title, {
    body: d.body || '',
    icon: '/app/icon-192.png',
    badge: '/app/icon-192.png',
    data: { url: d.url || '/app/' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/app/', self.location.origin).href;
  event.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of list) {
      if (new URL(c.url).pathname.startsWith('/app')) {
        try { await c.focus(); if ('navigate' in c) await c.navigate(target); return; } catch (e) { /* fall through to openWindow */ }
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});
