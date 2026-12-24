import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, FIELDS } from '../../api/jellyfin';
import { smart } from '../../api/smart';
import { seerr, titleOf } from '../../api/seerr';
import { recentSearches, rememberSearch } from '../../lib/recentSearches';
import { closeMatches, closeNames } from '../../lib/search';
import { useSeerrUser } from '../../lib/useSeerr';
import { useAutoFocus } from '../focus';
import { ItemCard, Keyboard, RequestableCard, Row } from '../ui';

const EXAMPLES = ['90s heist movies', 'Funny shows under 30 minutes', "Space movies I haven't seen"];

let lastTerm = ''; // Back from a result returns to the same search

export default function Search() {
  const [term, setTerm] = useState(lastTerm);
  const [q, setQ] = useState(lastTerm.trim());
  const me = useSeerrUser();
  useEffect(() => {
    lastTerm = term;
    const t = window.setTimeout(() => setQ(term.trim()), 350);
    return () => window.clearTimeout(t);
  }, [term]);
  const [recent] = useState(recentSearches);
  const ideas = useQuery({ queryKey: ['featured'], queryFn: () => api.featured(10), staleTime: 15 * 60_000 });
  const lib = useQuery({
    queryKey: ['search', q],
    queryFn: ({ signal }) => api.items({ searchTerm: q, includeItemTypes: 'Movie,Series,BoxSet', recursive: true, limit: 40, fields: `${FIELDS},OriginalTitle` }, signal),
    enabled: q.length > 1,
    staleTime: 5 * 60_000,
  });
  const ext = useQuery({ queryKey: ['seerr', 'search', q], queryFn: () => seerr.search(q), enabled: q.length > 1 && !!me.data, staleTime: 5 * 60_000 });
  const picks = useQuery({ queryKey: ['smart', 'search', q], queryFn: ({ signal }) => smart.search(q, signal), enabled: q.length > 1, staleTime: 5 * 60_000, retry: false });
  const fit = picks.data?.active ? picks.data : undefined;
  const mine = useMemo(() => closeMatches(lib.data?.Items, q), [lib.data, q]);
  const fits = fit?.items.filter((it) => !mine.some((m) => m.Id === it.Id)) ?? [];
  // for a description, a title search on TMDB finds unrelated names: keep only titles that really say it
  const more = (ext.data?.results ?? []).filter((r) => r.mediaType !== 'person' && (!fit || closeNames([titleOf(r)], q)));
  const looking = lib.isFetching || ext.isFetching || picks.isFetching;
  useAutoFocus();
  return (
    <div className="page">
      <div className="view">
        <div data-scroll="center" className="scroller">
          <div className="field field--on field--search">{term || <i>Search by title, or describe it</i>}</div>
          <Keyboard value={term} onChange={setTerm} />
          {term.trim().length < 2 && !!recent.length && (
            <div className="recent" data-row>
              {recent.slice(0, 6).map((r) => (
                <button key={r} className="btn btn--s" onClick={() => setTerm(r)}>
                  {r}
                </button>
              ))}
            </div>
          )}
          {term.trim().length < 2 && (
            <div className="recent" data-row>
              {EXAMPLES.map((x) => (
                <button key={x} className="btn btn--s" onClick={() => setTerm(x)}>
                  {x}
                </button>
              ))}
            </div>
          )}
          {term.trim().length < 2 && !!ideas.data?.Items.length && (
            <Row id="ideas" title="Something to watch" kind="poster">
              {ideas.data.Items.map((it) => (
                <ItemCard key={it.Id} it={it} kind="poster" fid={`ideas:${it.Id}`} />
              ))}
            </Row>
          )}
          <div onClickCapture={() => rememberSearch(q)}>
            {q.length > 1 && !!mine.length && (
              <Row key={`l${q}`} id="found" title="In your library" kind="poster">
                {mine.map((it) => (
                  <ItemCard key={it.Id} it={it} kind="poster" fid={`found:${it.Id}`} />
                ))}
              </Row>
            )}
            {!!fits.length && (
              <Row key={`f${q}`} id="fits" title={fit!.labels.length ? `In your library: ${fit!.labels.join(' · ')}` : 'Sounds like'} kind="poster">
                {fits.map((it) => (
                  <ItemCard key={it.Id} it={it} kind="poster" fid={`fits:${it.Id}`} />
                ))}
              </Row>
            )}
            {!!fit?.wanted.length && (
              <Row key={`w${q}`} id="wanted" title="Request something that fits" kind="poster">
                {fit.wanted.map((r) => (
                  <RequestableCard key={r.mediaType + r.id} r={r} fid={`wanted:${r.mediaType}${r.id}`} />
                ))}
              </Row>
            )}
            {q.length > 1 && !!more.length && (
              <Row key={`s${q}`} id="ask" title="Request something new" kind="poster">
                {more.map((r) => (
                  <RequestableCard key={r.mediaType + r.id} r={r} fid={`ask:${r.mediaType}${r.id}`} />
                ))}
              </Row>
            )}
            {q.length > 1 && !looking && !mine.length && !fits.length && !fit?.wanted.length && !more.length && <p className="note">Nothing found for "{q}".</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
