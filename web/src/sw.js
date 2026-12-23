// Keeps the app itself on the device, so it opens without a connection. The record is kept by the
// page (src/store/db.ts); nothing under /api/ ever passes through here.
const files = FILES;
const cacheName = 'chalk-VERSION';

/** What has a hash in its name never changes, so the copy of the version before will do. The rest is asked for anew. */
async function keep(file, cache) {
  const isHashed = file.startsWith('/assets/');
  const response = (isHashed && await caches.match(file)) || await fetch(file, isHashed ? {} : { cache: 'no-cache' });
  // While a version is going online its parts may still come from the one before, where an address that
  // names no file is the page. Better to stay with the old one and try again than to keep a mixture.
  const isWhole = file === '/'
    ? (text => files.some(f => f.endsWith('.js') && text.includes(f)))(await response.clone().text())
    : !response.headers.get('content-type')?.startsWith('text/html');
  if (!response.ok || !isWhole) throw new Error(`${file} isn't there yet.`);
  await cache.put(file, response);
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await Promise.all(files.map(file => keep(file, cache)));
    await self.skipWaiting();
  })());
  // Where a browser knows how, it takes the page from the cache itself, without waking this worker first.
  if (event.addRoutes) {
    event.waitUntil(event.addRoutes([
      { condition: { urlPattern: new URLPattern({ pathname: '/api/*' }) }, source: 'network' },
      { condition: { urlPattern: new URLPattern({ pathname: '/' }) }, source: { cacheName } },
      { condition: { urlPattern: new URLPattern({ pathname: '/assets/*' }) }, source: { cacheName } },
    ]).catch(() => {}));
  }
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
