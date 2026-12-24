import { useMemo } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { api, type Item } from '../api/jellyfin';
import { seerr } from '../api/seerr';
import { describe, tmdbFilters, type Description } from './describe';
import { describedItems, inTurn, isDescription, keywordLists } from './described';
import { picksFor, seedsFrom, tmdbKey } from './related';
import { plain } from './search';
import { useSeerrUser } from './useSeerr';

/** Everything in the library with tags and summaries. Loaded only once something needs it, then kept. */
const useCatalog = (enabled: boolean) => useQuery({ queryKey: ['catalog'], queryFn: api.catalog, enabled, staleTime: 15 * 60_000 });

export const BECAUSE_ROWS = 3;

/** Row `n` of "Because you watched": the title it is about, and what goes with it. */
export function useBecause(n: number, enabled = true): { seed?: Item; items?: Item[]; loading: boolean } {
  const catalog = useCatalog(enabled);
  const watched = useQuery({ queryKey: ['watched'], queryFn: () => api.watched(), enabled, staleTime: 5 * 60_000 });
  const me = useSeerrUser();
  const seeds = useMemo(() => (catalog.data && watched.data ? seedsFrom(catalog.data, watched.data, BECAUSE_ROWS) : undefined), [catalog.data, watched.data]);
  // the rows above are needed too, so that no title is picked twice
  const upTo = seeds && n < seeds.length ? seeds.slice(0, n + 1) : [];
  const recs = useQueries({
    queries: upTo.map((s) => ({
      queryKey: ['seerr', 'recommendations', tmdbKey(s)],
      queryFn: () => seerr.recommendations(s.Type === 'Series' ? 'tv' : 'movie', s.ProviderIds!.Tmdb).then((r) => r.results.map((x) => `${s.Type === 'Series' ? 'tv' : 'movie'}:${x.id}`)),
      enabled: !!me.data && !!s.ProviderIds?.Tmdb,
      staleTime: 60 * 60_000,
      retry: false,
    })),
  });
  // only while really fetching: signed out of Seerr, or Seerr down, the library's own tags have to do
  const waiting = me.isLoading || recs.some((r) => r.isLoading);
  const key = recs.map((r) => r.dataUpdatedAt).join();
  const items = useMemo(
    () => (catalog.data && watched.data && upTo.length && !waiting ? picksFor(catalog.data, watched.data, upTo.map((seed, i) => ({ seed, recommended: recs[i].data })))[n] : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [catalog.data, watched.data, seeds, waiting, key, n],
  );
  return { seed: seeds?.[n], items, loading: enabled && (catalog.isLoading || watched.isLoading || (!!upTo.length && waiting)) };
}

/**
 * Search by description. `titleFound` says whether the words are (part of) a title in the library, in which case
 * leftover words mean that title, not a description; undefined while that is still being looked up.
 */
export function useDescribed(q: string, titleFound: boolean | undefined) {
  const d = useMemo<Description>(() => describe(q), [q]);
  const active = q.length > 1 && isDescription(d, titleFound);
  const catalog = useCatalog(active);
  const person = useQuery({
    queryKey: ['search', 'cast', d.who],
    queryFn: async ({ signal }) => {
      const who = (await api.people(d.who!, signal)).Items.find((p) => plain(p.Name).startsWith(plain(d.who!)));
      return who ? (await api.personItems(who.Id)).Items.map((i) => i.Id) : [];
    },
    enabled: active && !!d.who,
    staleTime: 5 * 60_000,
  });
  const items = useMemo(() => {
    if (!active || !catalog.data || (d.who && !person.data)) return undefined;
    return describedItems(catalog.data, d, d.who ? person.data : undefined);
  }, [active, catalog.data, person.data, d]);

  // the same thing on TMDB, for titles to request
  const me = useSeerrUser();
  const lists = useMemo(() => keywordLists(d), [d]);
  const ask = active && d.understood && !d.who && !d.like && !!me.data;
  const keywords = useQuery({
    queryKey: ['seerr', 'keywords', 'described', lists],
    queryFn: () =>
      Promise.all(
        lists.map((names) =>
          Promise.all(names.map((name) => seerr.searchKeyword(name).then((r) => r.results.find((k) => k.name.toLowerCase() === name)?.id))).then((ids) => ids.filter((x) => x !== undefined)),
        ),
      ),
    enabled: ask && !!lists.length,
    staleTime: 24 * 3600_000,
  });
  const kw = lists.length ? keywords.data : [];
  const wanted = useQuery({
    queryKey: ['seerr', 'described', q, kw],
    queryFn: async () => {
      const [movies, shows] = await Promise.all(
        (['Movie', 'Series'] as const).map(async (type) => {
          const f = tmdbFilters(d, type, kw!);
          return f ? (await seerr.discoverFiltered(type === 'Movie' ? 'movies' : 'tv', f)).results : [];
        }),
      );
      return inTurn(movies, shows);
    },
    enabled: ask && !!kw,
    staleTime: 30 * 60_000,
  });
  return {
    active,
    labels: d.labels,
    items,
    loading: active && (catalog.isLoading || person.isLoading),
    wanted: wanted.data,
    wantedLoading: ask && (keywords.isLoading || wanted.isLoading),
  };
}
