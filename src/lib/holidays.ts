import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { seerr, MediaStatus, type SeerrResult } from '../api/seerr';
import { api } from '../api/jellyfin';

export interface Holiday {
  key: string;
  title: string;
  icon: string;
  /** TMDB keyword names, matched exactly (any of them counts) */
  keywords: string[];
  /** TMDB tags any movie with one holiday scene, so a movie only counts if its title or summary says so */
  match: RegExp;
  /** in season from [month, day] to [month, day], inclusive; may wrap past New Year */
  from: [number, number];
  to: [number, number];
  /** the holiday's date in a given year (month is 1-based) */
  day: (year: number) => [number, number];
  /** colors for the tile */
  bg: [string, string];
}

export const HOLIDAYS: Holiday[] = [
  { key: 'christmas', match: /christmas|x-?mas|\bsanta\b(?! (monica|fe|barbara|cruz|clarita|rosa|ana|maria|teresa)\b)|grinch|scrooge|north pole|yuletide|nativity|\belf\b|\belves\b|reindeer/i, day: () => [12, 25], title: 'Christmas movies', icon: '🎄', keywords: ['christmas', 'christmas party', 'santa claus'], from: [11, 15], to: [12, 31], bg: ['#14532d', '#991b1b'] },
  { key: 'valentines', match: /valentine/i, day: () => [2, 14], title: "Valentine's Day movies", icon: '💘', keywords: ["valentine's day"], from: [2, 1], to: [2, 15], bg: ['#831843', '#e11d48'] },
  { key: 'summer', match: /summer/i, day: () => [8, 1], title: 'Summer vacation movies', icon: '🏖️', keywords: ['summer vacation', 'summer camp', 'summer'], from: [6, 1], to: [8, 20], bg: ['#0369a1', '#f59e0b'] },
  { key: 'halloween', match: /halloween|trick.or.treat|all hallows|samhain/i, day: () => [10, 31], title: 'Halloween movies', icon: '🎃', keywords: ['halloween', 'trick or treating'], from: [9, 25], to: [10, 31], bg: ['#1c1917', '#ea580c'] },
];

const md = (m: number, d: number) => m * 100 + d;
export function inSeason(h: Holiday, now = new Date()) {
  const t = md(now.getMonth() + 1, now.getDate());
  const a = md(...h.from);
  const b = md(...h.to);
  return a <= b ? t >= a && t <= b : t >= a || t <= b;
}
export const holidaysNow = () => HOLIDAYS.filter((h) => inSeason(h));

/** The holiday coming up soonest, counting today (Christmas until Dec 25, then New Year's, then Valentine's...). */
export function nextHoliday(now = new Date()): Holiday {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  let best = HOLIDAYS[0];
  let bestT = Infinity;
  for (const h of HOLIDAYS)
    for (const y of [now.getFullYear(), now.getFullYear() + 1]) {
      const [m, d] = h.day(y);
      const t = new Date(y, m - 1, d).getTime();
      if (t >= today && t < bestT) (best = h), (bestT = t);
    }
  return best;
}

/** TMDB keyword ids for a holiday, looked up by name through Seerr (cached for a week). */
function useKeywordIds(h: Holiday | undefined, enabled = true) {
  return useQuery({
    queryKey: ['seerr', 'keywords', h?.key],
    enabled: !!h && enabled,
    staleTime: 7 * 24 * 3600_000,
    gcTime: 7 * 24 * 3600_000,
    queryFn: async () => {
      const found = await Promise.all(h!.keywords.map((name) => seerr.searchKeyword(name).catch(() => null)));
      // an outage is not "no such keyword", which would be remembered for a week
      if (found.every((r) => !r)) throw new Error("Seerr isn't answering");
      const ids = found.map((r, i) => r?.results.find((k) => k.name.toLowerCase() === h!.keywords[i])?.id);
      return [...new Set(ids.filter((x) => x !== undefined))];
    },
  });
}

const PER_LOAD = 5; // TMDB pages (20 movies each) fetched per load

/** Movies for a holiday, best known first (most TMDB votes; today's 'popularity' is just what's trending), split into ones on the server and ones to request. */
export function useHoliday(h: Holiday | undefined, enabled = true) {
  const kw = useKeywordIds(h, enabled);
  // what's on the server comes from Jellyfin itself (by TMDB id), so new movies count right away
  // instead of waiting for Seerr's library sync
  const lib = useQuery({ queryKey: ['jf', 'movieTmdbIndex'], queryFn: api.movieTmdbIndex, enabled, staleTime: 60_000 });
  const ids = kw.data ?? [];
  const q = useInfiniteQuery({
    queryKey: ['seerr', 'holiday', h?.key, ids.join('|')],
    enabled: enabled && ids.length > 0,
    staleTime: 30 * 60_000,
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const pages = await Promise.all(
        Array.from({ length: PER_LOAD }, (_, i) => seerr.discoverFiltered('movies', { keywords: ids.join('|'), sortBy: 'vote_count.desc', voteCountGte: 150 }, pageParam + i).catch(() => null)),
      );
      const ok = pages.filter((p) => !!p);
      if (!ok.length) throw new Error("Seerr isn't answering");
      const last = ok[ok.length - 1];
      return { results: ok.flatMap((p) => p.results), next: last && last.page < last.totalPages ? last.page + 1 : undefined };
    },
    getNextPageParam: (last) => last.next,
  });
  const seen = new Set<number>();
  const all: SeerrResult[] = [];
  for (const p of q.data?.pages ?? [])
    for (const r of p.results) {
      if (seen.has(r.id) || !h!.match.test(`${r.title ?? ''} ${r.overview ?? ''}`)) continue;
      seen.add(r.id);
      const jf = lib.data?.get(r.id);
      all.push({ ...r, mediaType: 'movie', ...(jf ? { mediaInfo: { ...(r.mediaInfo ?? { id: 0, tmdbId: r.id }), status: MediaStatus.AVAILABLE, jellyfinMediaId: jf } } : {}) });
    }
  const onServer = (r: SeerrResult) => r.mediaInfo?.status === MediaStatus.AVAILABLE || r.mediaInfo?.status === MediaStatus.PARTIALLY_AVAILABLE;
  return {
    loading: kw.isLoading || q.isLoading,
    error: kw.error ?? (q.data ? null : q.error),
    retry: () => (kw.error ? kw.refetch() : q.refetch()),
    noKeywords: kw.isSuccess && !ids.length,
    have: all.filter(onServer),
    missing: all.filter((r) => !onServer(r)),
    more: q.hasNextPage ? () => q.fetchNextPage() : undefined,
    loadingMore: q.isFetchingNextPage,
  };
}
