// Keeps the app itself on the device, so it opens without a connection. The record is kept by the
// page (src/store/db.ts); nothing under /api/ ever passes through here.
const files = FILES;
const cacheName = 'chalk-VERSION';

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(files.map(file => new Request(file, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name !== cacheName) await caches.delete(name);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const { request } = event, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // Every address is the same page; the newest one is fetched in the background with the next worker.
  const wanted = request.mode === 'navigate' ? '/' : request;
  event.respondWith(caches.open(cacheName).then(cache => cache.match(wanted)).then(kept => kept ?? fetch(request)));
});
