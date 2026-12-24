import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueries, useQuery } from '@tanstack/react-query';
import { api, FIELDS } from '../api/jellyfin';
import { seerr, SeerrError, titleOf, MediaStatus, type SeerrResult } from '../api/seerr';
import { PosterCard, SeerrCard, SeerrCollectionCard } from '../components/Cards';
import { Row } from '../components/Row';
import { IClose, ISearch } from '../components/Icons';
import { Empty } from '../components/Status';
import { clearSearches, recentSearches, rememberSearch } from '../lib/recentSearches';
import { closeMatches, closeNames } from '../lib/search';
import { useDescribed } from '../lib/useCatalog';
import { useSeerrUser } from '../lib/useSeerr';

const isHere = (r: SeerrResult) => r.mediaInfo?.status === MediaStatus.AVAILABLE || r.mediaInfo?.status === MediaStatus.PARTIALLY_AVAILABLE;
const EXAMPLES = ['90s heist movies', 'Funny shows under 30 minutes', "Space movies I haven't seen", 'Best thrillers with a twist'];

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
  const box = useRef<HTMLInputElement>(null);
  const [recent, setRecent] = useState(recentSearches);
  const me = useSeerrUser();
  // shared with the slideshow on Home, so it is usually there already
  const ideas = useQuery({ queryKey: ['featured'], queryFn: () => api.featured(10), staleTime: 15 * 60_000 });
  const lib = useQuery({
    queryKey: ['search', q],
    queryFn: ({ signal }) => api.items({ searchTerm: q, includeItemTypes: 'Movie,Series,BoxSet', recursive: true, limit: 40, fields: `${FIELDS},OriginalTitle` }, signal),
    enabled: q.length > 1,
    staleTime: 5 * 60_000,
  });
  // people get their own row, so a famous cast never crowds out the titles
  const people = useQuery({
    queryKey: ['search', 'people', q],
    queryFn: ({ signal }) => api.people(q, signal),
    enabled: q.length > 1,
    staleTime: 5 * 60_000,
  });
  const ext = useQuery({
    queryKey: ['seerr', 'search', q],
    queryFn: () => seerr.search(q),
    enabled: q.length > 1 && !!me.data,
    staleTime: 5 * 60_000,
  });
  const libItems = useMemo(() => closeMatches(lib.data?.Items, q), [lib.data, q]);
  const described = useDescribed(q, lib.isSuccess ? !!libItems.length : lib.isError ? false : undefined);
  const fits = described.items?.filter((it) => !libItems.some((l) => l.Id === it.Id));
  const wanted = described.wanted?.filter((r) => !isHere(r));
  // for a description, TMDB's title search finds unrelated names; keep only titles that really say it
  const extList = (ext.data?.results ?? []).filter((r) => r.mediaType !== 'person' && (!described.active || closeNames([titleOf(r)], q)));
  const peopleItems = people.data?.Items ?? [];
  // TMDB search has no collections, so look up which franchise the top movie results belong to
  const topMovies = extList.filter((r) => r.mediaType === 'movie').slice(0, 4);
  const details = useQueries({
    queries: topMovies.map((r) => ({ queryKey: ['seerr', 'movie', r.id], queryFn: () => seerr.movie(r.id), staleTime: 10 * 60_000 })),
  });
  const collections = [...new Map(details.flatMap((d) => (d.data?.collection ? [[d.data.collection.id, d.data.collection] as const] : []))).values()];
  const fitTitle = described.labels.length ? `In your library: ${described.labels.join(' · ')}` : 'Sounds like';
  return (
    <div className="page">
      <form
        className="searchbox"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          box.current?.blur(); // puts the phone's keyboard away
        }}
      >
        <ISearch />
        <input ref={box} className="search" autoFocus={!q} placeholder="Title, person or description" aria-label="Search" value={term} onChange={(e) => setTerm(e.target.value)} type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" />
        {term && (
          <button type="button" className="iconbtn searchbox__x" aria-label="Clear" onClick={() => (setTerm(''), setRecent(recentSearches()), box.current?.focus())}>
            <IClose />
          </button>
        )}
      </form>
      {term.trim().length < 2 && (
        <>
          {!!recent.length && (
            <section className="recent">
              <div className="recent__head">
                <h2>Recent searches</h2>
                <button className="pm__link" onClick={() => (clearSearches(), setRecent([]))}>
                  Clear
                </button>
              </div>
              <div className="chips">
                {recent.map((r) => (
                  <button key={r} className="chip" onClick={() => setTerm(r)}>
                    {r}
                  </button>
                ))}
              </div>
            </section>
          )}
          <section className="recent">
            <div className="recent__head">
              <h2>Or describe it</h2>
            </div>
            <div className="chips">
              {EXAMPLES.map((x) => (
                <button key={x} className="chip" onClick={() => setTerm(x)}>
                  {x}
                </button>
              ))}
            </div>
          </section>
          {!!ideas.data?.Items.length && (
            <Row title="Something to watch">
              {ideas.data.Items.map((it) => <PosterCard key={it.Id} it={it} />)}
            </Row>
          )}
        </>
      )}
      {q.length > 1 && term.trim().length > 1 && (
        // opening a result is what makes a search worth remembering
        <div onClickCapture={(e) => (e.target as HTMLElement).closest('a') && rememberSearch(q)}>
          {((lib.isLoading && !described.active) || !!libItems.length) && (
            <Row title="In your library" loading={lib.isLoading}>
              {libItems.map((it) => <PosterCard key={it.Id} it={it} />)}
            </Row>
          )}
          {described.active && (described.loading || !!fits?.length) && (
            <Row title={fitTitle} loading={described.loading}>
              {fits?.map((it) => <PosterCard key={it.Id} it={it} />)}
            </Row>
          )}
          {described.active && !described.loading && !!described.labels.length && !fits?.length && !libItems.length && <p className="search__none">Nothing in your library fits {described.labels.join(' · ')}.</p>}
          {me.data && (described.wantedLoading || !!wanted?.length) && (
            <Row title="Request something that fits" loading={described.wantedLoading}>
              {wanted?.map((r) => (
                <SeerrCard key={`${r.mediaType}${r.id}`} r={r} mixed />
              ))}
            </Row>
          )}
          {me.data && (!described.active || !!extList.length) && (
            <Row title="Request something new" loading={ext.isLoading}>
              {collections.map((c) => (
                <SeerrCollectionCard key={`c${c.id}`} c={c} />
              ))}
              {extList.map((r) => (
                <SeerrCard key={`${r.mediaType}${r.id}`} r={r} mixed />
              ))}
            </Row>
          )}
          {me.data && ext.isError && <p className="search__none">Couldn't search Seerr ({ext.error instanceof SeerrError ? `error ${ext.error.status}` : ext.error.message}). <button className="pm__link" onClick={() => ext.refetch()}>Try again</button></p>}
          {me.data && ext.isSuccess && !extList.length && !described.active && <p className="search__none">Nothing to request for "{q}".</p>}
          {!!peopleItems.length && (
            <Row title="People">
              {peopleItems.map((it) => <PosterCard key={it.Id} it={it} />)}
            </Row>
          )}
          {lib.isSuccess && people.isSuccess && !libItems.length && !peopleItems.length && !me.data && !described.labels.length && !fits?.length && <Empty icon={<ISearch />} title={`Nothing found for "${q}"`} text="Check the spelling, or try part of the title." />}
        </div>
      )}
    </div>
  );
}
