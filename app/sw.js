/* sw.js - service worker for #transformwithST (scope /app/). Handles Web Push and forces app files to revalidate on every load (no offline cache). */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith('/app/') || url.pathname.startsWith('/app/functions')) return;
  event.respondWith(fetch(req, { cache: 'no-cache' }).catch(() => fetch(req)));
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
