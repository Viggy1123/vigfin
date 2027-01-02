// Stands in for Vigfin's own server in front of a real Jellyfin: /jf goes to Jellyfin, /seerr gives a few made-up answers.
// test-server.mjs <port> <jellyfin port>
import http from 'node:http';
const [port, jellyfin] = process.argv.slice(2).map(Number);
const titles = ['Saturn Falls', 'A Quiet Signal', 'Redwood', 'Midnight Ferry', 'Paper Lanterns'];
const result = (i) => ({ id: 100 + i, mediaType: 'movie', title: titles[i], releaseDate: `${2020 + i}-01-01`, voteAverage: 6 + i / 2, ...(i === 1 ? { mediaInfo: { status: 3 } } : {}) });

http
  .createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const json = (o, headers = {}) => res.writeHead(200, { 'Content-Type': 'application/json', ...headers }).end(JSON.stringify(o));
    if (url.pathname === '/config.json') return json({ lanOrigin: `http://127.0.0.1:${port}`, publicOrigin: '' });
    if (url.pathname.startsWith('/seerr/api/v1')) {
      const p = url.pathname.slice(13);
      if (p === '/auth/jellyfin') return json({ id: 1, displayName: 'ann' }, { 'Set-Cookie': 'connect.sid=s%3Atest; Path=/; HttpOnly' });
      if (!req.headers.cookie?.includes('connect.sid=')) return res.writeHead(403).end('{}');
      if (p === '/auth/me') return json({ id: 1, displayName: 'ann' });
      if (p === '/request') return json(req.method === 'POST' ? { id: 1 } : { results: [{ id: 1, status: 2, type: 'movie', media: { tmdbId: 101, mediaType: 'movie', status: 3 } }] });
      const one = p.match(/^\/(movie|tv)\/(\d+)$/);
      if (one) return json({ ...result((Number(one[2]) - 100) % 5), overview: 'A radio operator picks up a voice that knows her name.', genres: [{ name: 'Drama' }], runtime: 104 });
      return json({ page: 1, totalPages: 1, results: titles.map((_, i) => result(i)) });
    }
    if (url.pathname.startsWith('/smart/')) {
      // the real picks come from smart/, tested there
      return fetch(`http://127.0.0.1:${jellyfin}/Items?recursive=true&includeItemTypes=Movie,Series&fields=Overview,Genres`, { headers: { Authorization: req.headers.authorization } })
        .then((r) => r.json())
        .then(({ Items }) =>
          url.pathname === '/smart/because'
            ? json([{ title: 'Because you watched Northbound', items: Items }])
            : json(url.searchParams.get('q').includes(' movies') ? { active: true, labels: ['1990s', 'Heist'], titles: [], items: Items, wanted: [result(2)] } : { active: false, labels: [], titles: [], items: [], wanted: [] }),
        )
        .catch(() => res.writeHead(502).end());
    }
    if (!url.pathname.startsWith('/jf/')) return res.writeHead(404).end();
    const up = http.request({ host: '127.0.0.1', port: jellyfin, path: req.url.slice(3), method: req.method, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    up.on('error', () => res.headersSent ? res.destroy() : res.writeHead(502).end());
    res.on('close', () => up.destroy());
    req.pipe(up);
  })
  .listen(port, '127.0.0.1');
