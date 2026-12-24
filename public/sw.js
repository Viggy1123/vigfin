// Minimal service worker: cache hashed build assets forever, keep the app shell fresh.
// API, image and video requests are never touched (nginx caches images server side).
const CACHE = 'vigfin-v2';
const KEEP = 120; // about two versions of the app
/** Drops the oldest files, so updates don't pile up on the device forever. */
async function trim(c) {
  const old = (await c.keys()).filter((r) => new URL(r.url).pathname.startsWith('/assets/'));
  await Promise.all(old.slice(0, Math.max(0, old.length - KEEP)).map((r) => c.delete(r)));
}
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
  if (!/^\/($|assets\/|library|item|play|search|discover|explore|collections?|favorites|watchlist|requests|genre|holidays?|guide|live)/.test(url.pathname)) return;
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(
      caches.open(CACHE).then(async (c) => {
        const hit = await c.match(e.request);
        if (hit) return hit;
        const res = await fetch(e.request);
        if (res.ok) c.put(e.request, res.clone()).then(() => trim(c));
        return res;
      }),
    );
    return;
  }
  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request)
        .then((res) => {
          // only a real page: an error page saved here would come back every time the server can't be reached
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put('/index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('/index.html')),
    );
  }
});
