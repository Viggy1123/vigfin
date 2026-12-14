import { useDeferredValue, useMemo, useState } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { api, type Item } from '../api/jellyfin';
import { seerr, SeerrError } from '../api/seerr';
import { PosterCard, SeerrCard, SeerrCollectionCard } from '../components/Cards';
import { Row } from '../components/Row';
import { useSeerrUser } from '../lib/useSeerr';

const words = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
/** Jellyfin's search also matches loosely (any word, overviews), so keep only results whose name has every word typed. */
function closeMatches(items: Item[] | undefined, q: string): Item[] {
  const want = words(q);
  return (items ?? []).filter((it) => {
    const have = words(`${it.Name ?? ''} ${(it as { OriginalTitle?: string }).OriginalTitle ?? ''}`);
    return want.every((w, i) => have.some((h) => (i === want.length - 1 ? h.startsWith(w) : h === w || h.startsWith(w))));
  });
}

export default function Search() {
  const [term, setTerm] = useState('');
  const q = useDeferredValue(term.trim());
  const me = useSeerrUser();
  const lib = useQuery({
    queryKey: ['search', q],
    queryFn: ({ signal }) => api.items({ searchTerm: q, includeItemTypes: 'Movie,Series,BoxSet', recursive: true, limit: 40 }, signal),
    enabled: q.length > 1,
    staleTime: 5 * 60_000,
  });
  // people get their own row, so a famous cast never crowds out the titles
  const people = useQuery({
    queryKey: ['search', 'people', q],
    queryFn: ({ signal }) => api.items({ searchTerm: q, includeItemTypes: 'Person', recursive: true, limit: 30 }, signal),
    enabled: q.length > 1,
    staleTime: 5 * 60_000,
  });
  const ext = useQuery({
    queryKey: ['seerr', 'search', q],
    queryFn: () => seerr.search(q),
    enabled: q.length > 1 && !!me.data,
    staleTime: 5 * 60_000,
  });
  const extList = (ext.data?.results ?? []).filter((r) => r.mediaType !== 'person');
  const libItems = useMemo(() => closeMatches(lib.data?.Items, q), [lib.data, q]);
  const peopleItems = people.data?.Items ?? [];
  // TMDB search has no collections, so look up which franchise the top movie results belong to
  const topMovies = extList.filter((r) => r.mediaType === 'movie').slice(0, 4);
  const details = useQueries({
    queries: topMovies.map((r) => ({ queryKey: ['seerr', 'movie', r.id], queryFn: () => seerr.movie(r.id), staleTime: 10 * 60_000 })),
  });
  const collections = [...new Map(details.flatMap((d) => (d.data?.collection ? [[d.data.collection.id, d.data.collection] as const] : []))).values()];
  return (
    <div className="page">
      <input className="search" autoFocus placeholder="Search movies, shows, people" value={term} onChange={(e) => setTerm(e.target.value)} type="search" />
      {q.length > 1 && (
        <>
          {(lib.isLoading || !!libItems.length) && (
            <Row title="In your library" loading={lib.isLoading}>
              {libItems.map((it) => <PosterCard key={it.Id} it={it} />)}
            </Row>
          )}
          {me.data && (
            <Row title="Request something new" loading={ext.isLoading}>
              {collections.map((c) => (
                <SeerrCollectionCard key={`c${c.id}`} c={c} />
              ))}
              {extList.map((r) => (
                <SeerrCard key={`${r.mediaType}${r.id}`} r={r} />
              ))}
            </Row>
          )}
          {me.data && ext.isError && <p className="search__none">Couldn't search Seerr ({ext.error instanceof SeerrError ? `error ${ext.error.status}` : ext.error.message}). <button className="pm__link" onClick={() => ext.refetch()}>Try again</button></p>}
          {me.data && ext.isSuccess && !extList.length && <p className="search__none">Nothing to request for "{q}".</p>}
          {!!peopleItems.length && (
            <Row title="People">
              {peopleItems.map((it) => <PosterCard key={it.Id} it={it} />)}
            </Row>
          )}
          {lib.isSuccess && people.isSuccess && !libItems.length && !peopleItems.length && !me.data && <p className="search__none">Nothing found for "{q}".</p>}
        </>
      )}
    </div>
  );
}
