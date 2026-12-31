import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import { extname, join } from 'node:path';
import { createHub } from '../../party/hub';
import { createSmart } from '../../smart/smart';

// A small stand-in for Jellyfin, Seerr and nginx, so the built app can be tested without a real server.
// It answers only what the app asks for, and remembers every request.

const DIST = join(import.meta.dirname, '../../dist');
const MEDIA = join(import.meta.dirname, 'media');
const TICKS = 10_000_000;
const LENGTH = 120 * TICKS; // clip.mp4
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.m4s': 'video/iso.segment', '.m3u8': 'application/vnd.apple.mpegurl', '.webmanifest': 'application/json' };

export interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: any;
  user: string | null;
}
type It = Record<string, any> & { Id: string; Name: string; Type: string };

function library(): It[] {
  const all: It[] = [
    { Id: 'lib-movies', Name: 'Movies', Type: 'CollectionFolder', CollectionType: 'movies' },
    { Id: 'lib-shows', Name: 'Shows', Type: 'CollectionFolder', CollectionType: 'tvshows' },
  ];
  for (let i = 0; i < 300; i++) all.push({ Id: `m${i}`, Name: `Movie ${String(i).padStart(3, '0')}`, Type: 'Movie', ProductionYear: 2000 + (i % 25), RunTimeTicks: LENGTH, Genres: i < 40 ? ['Comedy'] : ['Drama'], ProviderIds: { Tmdb: String(i + 1) }, RemoteTrailers: [{ Url: `https://www.youtube.com/watch?v=${i % 2 ? 'gone' : 'good'}${String(i).padStart(7, '0')}` }], Tags: i < 40 ? ['heist'] : ['romance', `tag ${i % 9}`], ...(i ? {} : { People: [{ Id: 'person-1', Name: 'Pat Actor', Role: 'Lead', Type: 'Actor' }] }) });
  all.push({ Id: 'spider', Name: "Spider-Man's Test", Type: 'Movie', RunTimeTicks: LENGTH });
  for (const s of ['a', 'b']) {
    all.push({ Id: `show-${s}`, Name: `Show ${s.toUpperCase()}`, Type: 'Series', ProductionYear: 2020, Status: 'Ended' });
    for (const n of [1, 2]) {
      all.push({ Id: `${s}-s${n}`, Name: `Season ${n}`, Type: 'Season', SeriesId: `show-${s}`, IndexNumber: n });
      for (const e of [1, 2]) all.push({ Id: `${s}-s${n}e${e}`, Name: `${s.toUpperCase()} episode ${n}x${e}`, Type: 'Episode', SeriesId: `show-${s}`, SeriesName: `Show ${s.toUpperCase()}`, SeasonId: `${s}-s${n}`, IndexNumber: e, ParentIndexNumber: n, RunTimeTicks: LENGTH });
    }
  }
  return all;
}

export async function startServer() {
  let items = library();
  let calls: Call[] = [];
  let users: Record<string, Record<string, any>> = {};
  /** What tests can change. */
  const options = { playbackDelay: 0, brokenFile: false, glitch: false, seerr: true, live: null as null | { channels: unknown[]; programs: unknown[] }, status: {} as Record<string, number>, sessions: [] as object[] };

  const withUser = (it: It, user: string) => ({ ...it, UserData: { Played: false, IsFavorite: false, PlaybackPositionTicks: 0, ...users[user]?.[it.Id] } });
  const streams = [
    { Index: 0, Type: 'Video', Codec: 'h264', DisplayTitle: '72p H264', Height: 72 },
    { Index: 1, Type: 'Audio', Codec: 'aac', Language: 'eng', DisplayTitle: 'English', IsDefault: true },
    { Index: 2, Type: 'Audio', Codec: 'aac', Language: 'fra', DisplayTitle: 'French' },
  ];

  function jellyfin(c: Call): { status?: number; json?: unknown; file?: string; delay?: number } {
    const { path: p, query: q, method, body } = c;
    const user = c.user;
    if (p === '/Users/AuthenticateByName') return body.Pw === 'pw' ? { json: { AccessToken: `token-${body.Username}`, User: { Id: body.Username, Name: body.Username } } } : { status: 401 };
    if (p === '/System/Info/Public') return { json: { ServerName: 'Test server' } };
    if (p === '/QuickConnect/Enabled') return { json: false };
    if (/^\/Videos\/[^/]+\/stream$/.test(p)) return { file: options.brokenFile ? 'broken' : 'clip.mp4' };
    if (p.startsWith('/hls/')) return { file: p.slice(5) };
    if (!user) return { status: 401 };
    const list = (l: It[]) => ({ json: { Items: l.map((x) => withUser(x, user)), TotalRecordCount: l.length } });
    const save = (id: string, d: object) => ({ json: ((users[user] ??= {})[id] = { ...users[user][id], ...d }) });
    let m: RegExpMatchArray | null;
    if (p === '/UserViews') return list(items.filter((x) => x.Type === 'CollectionFolder'));
    if (p === '/Users/Me') return { json: { Id: user, Name: user, Policy: {} } };
    if (p === '/UserItems/Resume') return list(items.filter((x) => users[user]?.[x.Id]?.PlaybackPositionTicks));
    if (p === '/Shows/NextUp') {
      const s = q.get('seriesId');
      return list(s ? items.filter((x) => x.SeriesId === s && x.Type === 'Episode' && !users[user]?.[x.Id]?.Played).slice(0, 1) : []);
    }
    if ((m = p.match(/^\/Shows\/([^/]+)\/Seasons$/))) return list(items.filter((x) => x.Type === 'Season' && x.SeriesId === m![1]));
    if ((m = p.match(/^\/Shows\/([^/]+)\/Episodes$/))) {
      let l = items.filter((x) => x.Type === 'Episode' && x.SeriesId === m![1] && (!q.get('seasonId') || x.SeasonId === q.get('seasonId')));
      if (q.get('startItemId')) l = l.slice(l.findIndex((x) => x.Id === q.get('startItemId')));
      return list(l.slice(0, Number(q.get('limit') ?? 1000)));
    }
    if (p === '/Items/Latest') return { json: items.filter((x) => x.Type === (q.get('parentId') === 'lib-shows' ? 'Series' : 'Movie')).slice(0, 24).map((x) => withUser(x, user)) };
    if (p === '/Items/Filters') return { json: { Genres: [...new Set(items.filter((x) => q.get('includeItemTypes')?.split(',').includes(x.Type)).flatMap((x) => x.Genres ?? []))] } };
    if (p === '/Persons') return list('pat actor'.includes(q.get('searchTerm')!.toLowerCase()) ? [{ Id: 'person-1', Name: 'Pat Actor', Type: 'Person' }] : []);
    if (p === '/Items' && q.get('ids')) return list(items.filter((x) => q.get('ids')!.split(',').includes(x.Id)));
    if (p === '/Items' && q.get('personIds')) return list(items.filter((x) => x.People?.some((y: { Id: string }) => y.Id === q.get('personIds'))));
    if (p === '/Items') {
      const types = q.get('includeItemTypes')?.split(',');
      const word = q.get('searchTerm')?.toLowerCase().replace(/[^a-z0-9]/g, '');
      const l = items.filter((x) => types?.includes(x.Type) && (!q.get('genres') || x.Genres?.includes(q.get('genres')!)) && (!q.get('nameStartsWith') || x.Name.startsWith(q.get('nameStartsWith')!)) && (!q.get('nameLessThan') || x.Name < q.get('nameLessThan')!) && (!word || x.Name.toLowerCase().replace(/[^a-z0-9]/g, '').includes(word)));
      const found = l.filter((x) => (q.get('filters') !== 'Likes' || users[user]?.[x.Id]?.Likes) && (q.get('filters') !== 'IsPlayed' || users[user]?.[x.Id]?.Played) && (q.get('filters') !== 'IsFavorite' || users[user]?.[x.Id]?.IsFavorite));
      const from = Number(q.get('startIndex') ?? 0);
      return { json: { Items: found.slice(from, from + Number(q.get('limit') ?? 1000)).map((x) => withUser(x, user)), TotalRecordCount: found.length } };
    }
    if ((m = p.match(/^\/Items\/([^/]+)\/PlaybackInfo$/))) {
      // like Jellyfin: the track choice only counts together with the file it is for
      const audio = (body.MediaSourceId === m[1] && body.AudioStreamIndex) || 1;
      const direct = body.EnableDirectPlay && audio === 1;
      return {
        delay: options.playbackDelay,
        json: { PlaySessionId: `play${calls.length}`, MediaSources: [{ Id: m[1], Container: 'mp4', Bitrate: 50_000, MediaStreams: streams, DefaultAudioStreamIndex: audio, SupportsDirectPlay: direct, SupportsDirectStream: true, ...(direct ? {} : { TranscodingUrl: `/hls/stream.m3u8?AudioStreamIndex=${audio}&TranscodeReasons=Test` }) }] },
      };
    }
    if ((m = p.match(/^\/Items\/([^/]+)\/Similar$/))) return list(items.filter((x) => x.Id !== m![1] && x.Type === items.find((y) => y.Id === m![1])?.Type).slice(0, 12));
    if ((m = p.match(/^\/Items\/([^/]+)$/))) {
      const it = items.find((x) => x.Id === m![1]);
      return it ? { json: withUser(it, user) } : { status: 404 };
    }
    if ((m = p.match(/^\/UserFavoriteItems\/(.+)$/))) return save(m[1], { IsFavorite: method === 'POST' });
    if ((m = p.match(/^\/UserPlayedItems\/(.+)$/))) return save(m[1], { Played: method === 'POST' });
    if ((m = p.match(/^\/UserItems\/(.+)\/Rating$/))) return save(m[1], { Likes: method === 'POST' });
    if (p.startsWith('/Sessions/Playing')) {
      if (p !== '/Sessions/Playing') save(body.ItemId, { PlaybackPositionTicks: body.PositionTicks, PlayedPercentage: (body.PositionTicks / LENGTH) * 100 });
      return { status: 204 };
    }
    if (p === '/LiveTv/Channels') return { json: { Items: options.live?.channels ?? [] } };
    if (p === '/LiveTv/Programs') return { json: { Items: options.live?.programs ?? [] } };
    if (p === '/Sessions' && method === 'GET') return { json: options.sessions };
    return { status: method === 'GET' ? 404 : 204 };
  }

  function seerr({ path: p, query: q, method }: Call): { status?: number; json?: unknown } {
    if (!options.seerr) return { status: 502 };
    if (p === '/auth/me' || p === '/auth/jellyfin') return { json: { id: 1, displayName: 'tester', permissions: 2 } };
    if (p === '/request' && method === 'POST') return { json: { id: 1 } };
    if (p === '/request') return { json: { results: Array.from({ length: Number(q.get('take')) }, (_, i) => ({ id: i, status: 2, type: 'movie', media: { tmdbId: 5000 + i, mediaType: 'movie', status: 3 } })) } };
    if (p === '/search/keyword') return { json: { page: 1, totalPages: 1, results: [{ id: 7, name: q.get('query') }] } };
    const one = p.match(/^\/(movie|tv)\/(\d+)$/);
    if (one) return { json: { id: Number(one[2]), mediaType: one[1], title: `Outside ${one[2]}`, watchProviders: [], ...(one[1] === 'tv' ? { seasons: [1, 2, 3].map((n) => ({ seasonNumber: n, episodeCount: 8 })) } : {}) } };
    const page = Number(q.get('page') ?? 1);
    return { json: { page, totalPages: 3, totalResults: 60, results: Array.from({ length: 20 }, (_, i) => ({ id: page * 1000 + i, mediaType: /tv/.test(p) ? 'tv' : 'movie', title: `Outside ${page * 1000 + i}`, overview: 'christmas valentine summer halloween' })) } };
  }

  const server = http.createServer(async (req, res) => {
    if (hub.handle(req, res)) return; // first: it reads the body itself
    const url = new URL(req.url!, 'http://x');
    let raw = '';
    for await (const b of req) raw += b;
    const sendFile = (file: string) => {
      const size = statSync(file).size;
      const r = req.headers.range?.match(/bytes=(\d+)-(\d*)/);
      const from = r ? Number(r[1]) : 0;
      const to = r?.[2] ? Math.min(Number(r[2]), size - 1) : size - 1;
      res.writeHead(r ? 206 : 200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Content-Length': to - from + 1, 'Accept-Ranges': 'bytes', ...(r ? { 'Content-Range': `bytes ${from}-${to}/${size}` } : {}) });
      createReadStream(file, { start: from, end: to }).pipe(res);
    };
    const api = url.pathname.match(/^\/(jf|seerr\/api\/v1)(\/.*)$/);
    if (api) {
      const token = req.headers.authorization?.match(/Token="token-([^"]*)"/)?.[1] ?? null;
      const call: Call = { method: req.method!, path: api[2], query: url.searchParams, body: raw ? JSON.parse(raw) : undefined, user: token };
      calls.push(call);
      const forced = Object.entries(options.status).find(([k]) => call.path.includes(k));
      const r: ReturnType<typeof jellyfin> = forced ? { status: forced[1] } : api[1] === 'jf' ? jellyfin(call) : seerr(call);
      if (r.delay) await new Promise((ok) => setTimeout(ok, r.delay));
      if (r.file === 'broken') {
        res.writeHead(200, { 'Content-Type': 'video/mp4' });
        return res.end('this is not a video');
      }
      if (options.glitch && r.file === 'stream.m4s') {
        // the second piece (6 to 12 s) arrives, but its last two thirds can't be decoded
        const b = readFileSync(join(MEDIA, r.file));
        const at = b.indexOf('mdat', 10390);
        const size = b.readUInt32BE(at - 4);
        for (let i = at + 4 + Math.floor(size / 3); i < at + size - 8; i++) b[i] = (i * 73 + 19) & 255;
        const [from, to] = (req.headers.range ?? `bytes=0-${b.length - 1}`).slice(6).split('-').map(Number);
        const end = to || b.length - 1;
        res.writeHead(206, { 'Content-Type': 'video/mp4', 'Content-Length': end - from + 1, 'Content-Range': `bytes ${from}-${end}/${b.length}` });
        return res.end(b.subarray(from, end + 1));
      }
      if (r.file) return sendFile(join(MEDIA, r.file));
      res.writeHead(r.status ?? 200, { 'Content-Type': 'application/json' });
      return res.end(r.json === undefined ? '' : JSON.stringify(r.json));
    }
    if (smart.handle(req, res)) return;
    if (url.pathname === '/config.json') return res.end('{}');
    const tv = url.pathname.startsWith('/tv/');
    const file = join(DIST, url.pathname);
    if (extname(url.pathname) && existsSync(file)) return sendFile(file);
    if (url.pathname.startsWith('/assets/')) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-cache' });
    res.end(readFileSync(join(DIST, tv ? 'tv/index.html' : 'index.html')));
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const port = (server.address() as { port: number }).port;
  // the real watch party service, asking this stand-in who people are
  const hub = createHub({ jellyfin: `http://127.0.0.1:${port}/jf` });
  const smart = createSmart({ jellyfin: `http://127.0.0.1:${port}/jf`, seerr: `http://127.0.0.1:${port}/seerr` });
  let reachable = true;
  server.on('upgrade', (req, socket, head) => (reachable ? hub.upgrade(req, socket, head) : socket.destroy()));

  return {
    url: `http://127.0.0.1:${port}`,
    /** The watch party with this code, as the service sees it. */
    party: (code: string) => hub.rooms.get(code),
    /** Break every party connection, and keep it broken until called with false. */
    cutParty(broken: boolean) {
      reachable = !broken;
      if (broken) hub.cut();
    },
    options,
    calls: (path?: string | RegExp) => calls.filter((c) => !path || (typeof path === 'string' ? c.path === path : path.test(c.path))),
    forget: () => void (calls = []),
    userData: (user: string, id: string) => users[user]?.[id],
    setUserData: (user: string, id: string, d: object) => void ((users[user] ??= {})[id] = d),
    reset() {
      reachable = true;
      items = library();
      calls = [];
      users = {};
      Object.assign(options, { playbackDelay: 0, brokenFile: false, glitch: false, seerr: true, live: null, status: {}, sessions: [] });
    },
    close: () => new Promise((ok) => (hub.stop(), server.closeAllConnections(), server.close(ok))),
  };
}
export type TestServer = Awaited<ReturnType<typeof startServer>>;
