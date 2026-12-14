import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { seerr, MediaStatus, type SeerrResult } from '../api/seerr';

export interface Holiday {
  key: string;
  title: string;
  icon: string;
  /** TMDB keyword names, matched exactly (any of them counts) */
  keywords: string[];
  /** in season from [month, day] to [month, day], inclusive; may wrap past New Year */
  from: [number, number];
  to: [number, number];
  /** colors for the tile */
  bg: [string, string];
}

export const HOLIDAYS: Holiday[] = [
  { key: 'christmas', title: 'Christmas movies', icon: '🎄', keywords: ['christmas', 'christmas party', 'santa claus'], from: [11, 15], to: [12, 31], bg: ['#14532d', '#991b1b'] },
  { key: 'new-year', title: "New Year's movies", icon: '🎆', keywords: ["new year's eve", 'new year'], from: [12, 26], to: [1, 3], bg: ['#1e1b4b', '#a16207'] },
  { key: 'valentines', title: "Valentine's Day movies", icon: '💘', keywords: ["valentine's day"], from: [2, 1], to: [2, 15], bg: ['#831843', '#e11d48'] },
  { key: 'easter', title: 'Easter movies', icon: '🐣', keywords: ['easter', 'easter bunny'], from: [3, 20], to: [4, 25], bg: ['#166534', '#a78bfa'] },
  { key: 'july-4', title: 'Fourth of July movies', icon: '🎇', keywords: ['independence day (usa)', 'fourth of july', '4th of july'], from: [6, 25], to: [7, 5], bg: ['#1e3a8a', '#b91c1c'] },
  { key: 'summer', title: 'Summer vacation movies', icon: '🏖️', keywords: ['summer vacation', 'summer camp', 'summer'], from: [6, 1], to: [8, 20], bg: ['#0369a1', '#f59e0b'] },
  { key: 'halloween', title: 'Halloween movies', icon: '🎃', keywords: ['halloween', 'trick or treating'], from: [9, 25], to: [10, 31], bg: ['#1c1917', '#ea580c'] },
  { key: 'thanksgiving', title: 'Thanksgiving movies', icon: '🦃', keywords: ['thanksgiving'], from: [11, 1], to: [11, 30], bg: ['#78350f', '#ca8a04'] },
];

const md = (m: number, d: number) => m * 100 + d;
export function inSeason(h: Holiday, now = new Date()) {
  const t = md(now.getMonth() + 1, now.getDate());
  const a = md(...h.from);
  const b = md(...h.to);
  return a <= b ? t >= a && t <= b : t >= a || t <= b;
}
export const holidaysNow = () => HOLIDAYS.filter((h) => inSeason(h));

/** TMDB keyword ids for a holiday, looked up by name through Seerr (cached for a week). */
function useKeywordIds(h: Holiday | undefined, enabled = true) {
  return useQuery({
    queryKey: ['seerr', 'keywords', h?.key],
    enabled: !!h && enabled,
    staleTime: 7 * 24 * 3600_000,
    gcTime: 7 * 24 * 3600_000,
    queryFn: async () => {
      const ids: number[] = [];
      for (const name of h!.keywords) {
        const res = await seerr.searchKeyword(name).catch(() => null);
        const hit = res?.results.find((k) => k.name.toLowerCase() === name);
        if (hit && !ids.includes(hit.id)) ids.push(hit.id);
      }
      return ids;
    },
  });
}

const PER_LOAD = 5; // TMDB pages (20 movies each) fetched per load

/** Movies for a holiday, most popular first, split into ones on the server and ones to request. */
export function useHoliday(h: Holiday | undefined, enabled = true) {
  const kw = useKeywordIds(h, enabled);
  const ids = kw.data ?? [];
  const q = useInfiniteQuery({
    queryKey: ['seerr', 'holiday', h?.key, ids.join('|')],
    enabled: enabled && ids.length > 0,
    staleTime: 6 * 3600_000,
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const pages = await Promise.all(
        Array.from({ length: PER_LOAD }, (_, i) => seerr.discoverFiltered('movies', { keywords: ids.join('|'), sortBy: 'popularity.desc' }, pageParam + i).catch(() => null)),
      );
      const ok = pages.filter((p) => !!p);
      const last = ok[ok.length - 1];
      return { results: ok.flatMap((p) => p.results), next: last && last.page < last.totalPages ? last.page + 1 : undefined };
    },
    getNextPageParam: (last) => last.next,
  });
  const seen = new Set<number>();
  const all: SeerrResult[] = [];
  for (const p of q.data?.pages ?? [])
    for (const r of p.results) if (!seen.has(r.id)) (seen.add(r.id), all.push({ ...r, mediaType: 'movie' }));
  const onServer = (r: SeerrResult) => r.mediaInfo?.status === MediaStatus.AVAILABLE || r.mediaInfo?.status === MediaStatus.PARTIALLY_AVAILABLE;
  return {
    loading: kw.isLoading || q.isLoading,
    noKeywords: kw.isSuccess && !ids.length,
    have: all.filter(onServer),
    missing: all.filter((r) => !onServer(r)),
    more: q.hasNextPage ? () => q.fetchNextPage() : undefined,
    loadingMore: q.isFetchingNextPage,
  };
}
