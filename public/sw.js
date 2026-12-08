// Minimal service worker: cache hashed build assets forever, keep the app shell fresh.
// API, image and video requests are never touched (nginx caches images server side).
const CACHE = 'vigfin-v2';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // only our own app; Jellyfin's pages and API (passed through by nginx) are never touched
  if (url.pathname.startsWith('/jf/') || url.pathname.startsWith('/seerr/') || url.pathname.startsWith('/web')) return;
  if (!/^\/($|assets\/|library|item|play|search|discover|explore|collections?|favorites|watchlist|requests)/.test(url.pathname)) return;
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(
      caches.open(CACHE).then(async (c) => {
        const hit = await c.match(e.request);
        if (hit) return hit;
        const res = await fetch(e.request);
        if (res.ok) c.put(e.request, res.clone());
        return res;
      }),
    );
    return;
  }
  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('/index.html', copy));
          return res;
        })
        .catch(() => caches.match('/index.html')),
    );
  }
});
