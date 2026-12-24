import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createSmart, type BecauseRow, type SmartSearch } from '../../smart/smart';

let server: http.Server;
let base = '';
let calls: string[] = [];
let seerrUp = true;
const movies = Array.from({ length: 30 }, (_, i) => ({ Id: `m${i}`, Name: `Film ${i}`, Type: 'Movie', ProductionYear: 1990 + i, Genres: ['Crime'], Tags: [i < 12 ? 'heist' : 'boxing'], ProviderIds: { Tmdb: String(100 + i) }, UserData: { Played: i === 0 } }));

beforeEach(async () => {
  calls = [];
  seerrUp = true;
  server = http.createServer((req, res) => {
    if (smart.handle(req, res)) return;
    const url = new URL(req.url!, 'http://x');
    calls.push(url.pathname);
    const json = (status: number, body: unknown) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    if (url.pathname.startsWith('/seerr')) {
      if (!seerrUp || req.headers.cookie !== 'connect.sid=abc') return json(403, {});
      if (url.pathname.endsWith('/recommendations')) return json(200, { results: [{ id: 109 }] });
      if (url.pathname.endsWith('/keyword')) return json(200, { results: [{ id: 7, name: url.searchParams.get('query') }] });
      return json(200, { results: [{ id: 1, mediaType: 'movie', title: 'Not here' }, { id: 2, mediaType: 'movie', title: 'Here', mediaInfo: { status: 5 } }] });
    }
    const user = req.headers.authorization?.match(/Token="t-(\w+)"/)?.[1];
    if (!user) return json(401, {});
    if (url.pathname === '/jf/Users/Me') return json(200, { Id: user });
    if (url.searchParams.get('userId') !== user) return json(403, {});
    json(200, { Items: url.searchParams.get('filters') === 'IsPlayed' ? (user === 'ann' ? [movies[0]] : []) : movies });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const smart = createSmart({ jellyfin: `${base}/jf`, seerr: `${base}/seerr` });
});
afterEach(() => {
  server.closeAllConnections();
  server.close();
});
const ask = (path: string, user?: string, cookie = 'other=1; connect.sid=abc') =>
  fetch(`${base}/smart/${path}`, { headers: { ...(user ? { Authorization: `MediaBrowser Token="t-${user}"` } : {}), Cookie: cookie } });

it('picks rows for the person asking, with what TMDB recommends first', async () => {
  const rows = (await (await ask('because', 'ann')).json()) as BecauseRow[];
  expect(rows.map((r) => r.title)).toEqual(['Because you watched Film 0']);
  expect(rows[0].items[0].Name).toBe('Film 9');
  expect(rows[0].items.map((i) => i.Id)).not.toContain('m0');
  expect(rows[0].items[0]).not.toHaveProperty('Tags');
  expect(await (await ask('because', 'bob')).json()).toEqual([]);
});

it('still picks rows when Seerr is down, and does not remember that it was', async () => {
  seerrUp = false;
  const first = async () => ((await (await ask('because', 'ann')).json()) as BecauseRow[])[0].items[0].Name;
  expect(await first()).not.toBe('Film 9');
  seerrUp = true;
  expect(await first()).toBe('Film 9');
});

it('refuses without a sign-in, and with one that has ended, even when the library is remembered', async () => {
  expect((await ask('because')).status).toBe(401);
  await ask('because', 'ann');
  const r = await fetch(`${base}/smart/because`, { headers: { Authorization: 'MediaBrowser Token="old"' } });
  expect(r.status).toBe(401);
});

it('answers a description from the library and with what can be requested', async () => {
  const s = (await (await ask('search?q=' + encodeURIComponent('90s heist movies'), 'ann')).json()) as SmartSearch;
  expect(s.active).toBe(true);
  expect(s.labels).toEqual(['1990s', 'Heist', 'Movies']);
  expect(s.items.map((i) => i.ProductionYear).sort()).toEqual([1990, 1991, 1992, 1993, 1994, 1995, 1996, 1997, 1998, 1999]);
  expect(s.wanted.map((r) => r.title)).toEqual(['Not here']);
});

it('leaves a plain title to the normal search, without loading the library', async () => {
  expect(await (await ask('search?q=matrix', 'ann')).json()).toMatchObject({ active: false });
  expect(calls).toEqual(['/jf/Users/Me']);
});
