import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueries, useQuery } from '@tanstack/react-query';
import { api, FIELDS } from '../api/jellyfin';
import { seerr, SeerrError } from '../api/seerr';
import { PosterCard, SeerrCard, SeerrCollectionCard } from '../components/Cards';
import { Row } from '../components/Row';
import { closeMatches } from '../lib/search';
import { useSeerrUser } from '../lib/useSeerr';

export default function Search() {
  // the search is kept in the address, so Back from a result returns to it
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [term, setTerm] = useState(q);
  // look things up once typing pauses, not for every letter
  useEffect(() => {
    const t = window.setTimeout(() => term.trim() !== q && setParams(term.trim() ? { q: term.trim() } : {}, { replace: true }), 250);
    return () => window.clearTimeout(t);
  }, [term, q, setParams]);
  const me = useSeerrUser();
  const lib = useQuery({
    queryKey: ['search', q],
    queryFn: ({ signal }) => api.items({ searchTerm: q, includeItemTypes: 'Movie,Series,BoxSet', recursive: true, limit: 40, fields: `${FIELDS},OriginalTitle` }, signal),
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
      <input className="search" autoFocus={!q} placeholder="Search movies, shows, people" value={term} onChange={(e) => setTerm(e.target.value)} type="search" />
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
