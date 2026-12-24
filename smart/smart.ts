import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Item, ItemsResult } from '../src/api/jellyfin';
import type { Paged, SeerrResult } from '../src/api/seerr';
import { describe, tmdbFilters, type Description } from '../src/lib/describe';
import { describedItems, inTurn, isDescription, keywordLists } from '../src/lib/described';
import { picksFor, seedsFrom, tmdbKey } from '../src/lib/related';
import { closeMatches, plain } from '../src/lib/search';

// "Because you watched" rows and search by description, worked out here because a TV is too slow to go through a whole
// library (and Roku can't run the web app's code). Every request carries the viewer's own sign-in and is passed on with
// it, so nobody sees more than Jellyfin and Seerr would show them.

export interface BecauseRow {
  title: string;
  items: Item[];
}
export interface SmartSearch {
  /** false: the words are a title, or nothing that can be looked for this way */
  active: boolean;
  labels: string[];
  /** titles whose name has the words */
  titles: Item[];
  /** other titles that fit the description */
  items: Item[];
  /** the same on TMDB, not in the library yet */
  wanted: SeerrResult[];
}
export interface SmartOptions {
  jellyfin: string;
  seerr: string;
  log?: (msg: string) => void;
}

const ROWS = 3;
const FIELDS = 'PrimaryImageAspectRatio,ProductionYear,EndDate,Status,CommunityRating,ChildCount,Genres,Overview,Tags,ProviderIds,OriginalTitle';
const CATALOG_TTL = 5 * 60_000;
const RECS_TTL = 6 * 3600_000;

class Refused extends Error {
  constructor(public status: number) {
    super(`status ${status}`);
  }
}

/** Remembers answers for a while, the newest `max` of them. Two askers at once share one lookup; failures are forgotten. */
function remember<T>(max: number, ttl: number) {
  const kept = new Map<string, { at: number; value: Promise<T> }>();
  return (key: string, get: () => Promise<T>): Promise<T> => {
    const hit = kept.get(key);
    kept.delete(key);
    if (hit && Date.now() - hit.at < ttl) {
      kept.set(key, hit);
      return hit.value;
    }
    const entry = { at: Date.now(), value: get() };
    kept.set(key, entry);
    entry.value.catch(() => kept.get(key) === entry && kept.delete(key));
    if (kept.size > max) kept.delete(kept.keys().next().value!);
    return entry.value;
  };
}

/** Adds the service (paths under /smart/) to a web server. */
export function createSmart(o: SmartOptions) {
  // a catalog can be tens of megabytes: only the last few people's are kept
  const catalogs = remember<Item[]>(3, CATALOG_TTL);
  const recommendations = remember<string[]>(500, RECS_TTL);
  const keywordIds = remember<number | undefined>(500, 24 * 3600_000);
  const log = o.log ?? (() => {});

  async function get<T>(url: string, headers: Record<string, string>, ms: number): Promise<T> {
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(ms) });
    if (!r.ok) {
      await r.body?.cancel();
      throw new Refused(r.status);
    }
    return (await r.json()) as T;
  }

  /** One viewer's Jellyfin and Seerr. */
  async function viewer(req: IncomingMessage) {
    const auth = req.headers.authorization;
    if (!auth) throw new Refused(401);
    const jf = <T>(path: string, q: Record<string, string | number | boolean> = {}) =>
      get<T>(`${o.jellyfin}${path}?${new URLSearchParams(Object.entries(q).map(([k, v]) => [k, String(v)]))}`, { Authorization: auth }, 20_000);
    // asked every time: a sign-in that was ended stops working here too
    const { Id: userId } = await jf<{ Id: string }>('/Users/Me');
    const cookie = req.headers.cookie?.match(/(?:^|;\s*)(connect\.sid=[^;\s]+)/)?.[1];
    return {
      jf,
      userId,
      /** Null when signed out of Seerr, or when it doesn't answer: then the library's own tags have to do. */
      seerr: async <T>(path: string): Promise<T | null> => (cookie ? get<T>(`${o.seerr}/api/v1${path}`, { Cookie: cookie }, 6000).catch(() => null) : null),
      catalog: () =>
        catalogs(userId, () =>
          jf<ItemsResult>('/Items', { userId, includeItemTypes: 'Movie,Series', recursive: true, fields: FIELDS, imageTypeLimit: 1, enableImageTypes: 'Primary,Thumb,Backdrop,Logo', enableTotalRecordCount: false }).then((r) => r.Items),
        ),
    };
  }
  type Viewer = Awaited<ReturnType<typeof viewer>>;

  /** An answer from Seerr worth remembering. "No answer" is not. */
  const sure = async <T>(ask: Promise<T | null>): Promise<T> => {
    const r = await ask;
    if (r === null) throw new Refused(502);
    return r;
  };

  /** What the apps show. The tags are only for picking. */
  const slim = ({ Tags: _t, ProviderIds: _p, OriginalTitle: _o, ...it }: Item): Item => it;

  async function because(v: Viewer): Promise<BecauseRow[]> {
    const [catalog, watched] = await Promise.all([
      v.catalog(),
      v.jf<ItemsResult>('/Items', { userId: v.userId, includeItemTypes: 'Movie,Episode', recursive: true, filters: 'IsPlayed', sortBy: 'DatePlayed', sortOrder: 'Descending', limit: 60, enableImages: false, enableTotalRecordCount: false }),
    ]);
    const seeds = seedsFrom(catalog, watched.Items, ROWS);
    const recommended = await Promise.all(
      seeds.map((s) => {
        const type = s.Type === 'Series' ? 'tv' : 'movie';
        const id = s.ProviderIds?.Tmdb;
        if (!id || !/^\d+$/.test(id)) return undefined;
        return recommendations(tmdbKey(s), () => sure(v.seerr<Paged<SeerrResult>>(`/${type}/${id}/recommendations?page=1`)).then((r) => r.results.map((x) => `${type}:${x.id}`))).catch(() => undefined);
      }),
    );
    return picksFor(catalog, watched.Items, seeds.map((seed, i) => ({ seed, recommended: recommended[i] })))
      .map((items, i) => ({ title: `Because you watched ${seeds[i].Name}`, items: items.map(slim) }))
      .filter((r) => r.items.length > 0);
  }

  async function wantedFor(v: Viewer, d: Description): Promise<SeerrResult[]> {
    if (!d.understood || d.who || d.like) return [];
    const ids = await Promise.all(
      keywordLists(d).map((names) =>
        Promise.all(
          names.map((name) =>
            keywordIds(name, () => sure(v.seerr<Paged<{ id: number; name: string }>>(`/search/keyword?query=${encodeURIComponent(name)}&page=1`)).then((r) => r.results.find((k) => k.name.toLowerCase() === name)?.id)).catch(() => undefined),
          ),
        ).then((l) => l.filter((x) => x !== undefined)),
      ),
    );
    const [movies, shows] = await Promise.all(
      (['Movie', 'Series'] as const).map(async (type) => {
        const f = tmdbFilters(d, type, ids);
        if (!f) return [];
        const q = new URLSearchParams(Object.entries({ ...f, page: 1 }).map(([k, x]) => [k, String(x)]));
        return (await v.seerr<Paged<SeerrResult>>(`/discover/${type === 'Movie' ? 'movies' : 'tv'}?${q}`))?.results ?? [];
      }),
    );
    // 4 and 5: (partly) in the library already
    return inTurn(movies, shows).filter((r) => r.mediaInfo?.status !== 4 && r.mediaInfo?.status !== 5);
  }

  async function search(v: Viewer, q: string): Promise<SmartSearch> {
    const none: SmartSearch = { active: false, labels: [], titles: [], items: [], wanted: [] };
    const d = describe(q);
    // most searches are plain titles: those never need the library list
    if (q.length < 2 || !isDescription(d, false)) return none;
    const catalog = await v.catalog();
    const titles = closeMatches(catalog, q);
    if (!isDescription(d, titles.length > 0)) return none;
    const [cast, wanted] = await Promise.all([
      d.who &&
        v.jf<ItemsResult>('/Persons', { userId: v.userId, searchTerm: d.who, limit: 30 }).then(async (r) => {
          const who = r.Items.find((p) => plain(p.Name).startsWith(plain(d.who!)));
          return who ? (await v.jf<ItemsResult>('/Items', { userId: v.userId, personIds: who.Id, includeItemTypes: 'Movie,Series', recursive: true, enableImages: false })).Items.map((i) => i.Id) : [];
        }),
      wantedFor(v, d),
    ]);
    const items = describedItems(catalog, d, cast || undefined).filter((it) => !titles.includes(it));
    return { active: true, labels: d.labels, titles: titles.slice(0, 40).map(slim), items: items.map(slim), wanted };
  }

  /** Answers requests under /smart/. False when the request is for someone else. */
  function handle(req: IncomingMessage, res: ServerResponse): boolean {
    const url = new URL(req.url ?? '/', 'http://x');
    if (!url.pathname.startsWith('/smart/')) return false;
    const answer = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    const what = url.pathname.slice('/smart/'.length);
    if (what === 'health') answer(200, { ok: true });
    else if (req.method !== 'GET' || (what !== 'because' && what !== 'search')) answer(404, {});
    else
      viewer(req)
        .then((v): Promise<unknown> => (what === 'because' ? because(v) : search(v, (url.searchParams.get('q') ?? '').trim().slice(0, 200))))
        .then(
          (r) => answer(200, r),
          (e: unknown) => {
            const denied = e instanceof Refused && (e.status === 401 || e.status === 403);
            if (!denied) log(`${what}: ${e instanceof Error ? e.message : e}`);
            answer(denied ? 401 : 502, {});
          },
        );
    return true;
  }
  return { handle };
}
