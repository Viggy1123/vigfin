import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/jellyfin';
import { seerr } from '../../api/seerr';
import { recentSearches, rememberSearch } from '../../lib/recentSearches';
import { useSeerrUser } from '../../lib/useSeerr';
import { useAutoFocus } from '../focus';
import { ItemCard, Keyboard, RequestableCard, Row } from '../ui';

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
    queryFn: ({ signal }) => api.items({ searchTerm: q, includeItemTypes: 'Movie,Series,BoxSet', recursive: true, limit: 40 }, signal),
    enabled: q.length > 1,
    staleTime: 5 * 60_000,
  });
  const ext = useQuery({ queryKey: ['seerr', 'search', q], queryFn: () => seerr.search(q), enabled: q.length > 1 && !!me.data, staleTime: 5 * 60_000 });
  const more = (ext.data?.results ?? []).filter((r) => r.mediaType !== 'person');
  useAutoFocus();
  return (
    <div className="page">
      <div className="view">
        <div data-scroll="center" className="scroller">
          <div className="field field--on field--search">{term || <i>Search movies and shows</i>}</div>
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
          {term.trim().length < 2 && !!ideas.data?.Items.length && (
            <Row id="ideas" title="Something to watch" kind="poster">
              {ideas.data.Items.map((it) => (
                <ItemCard key={it.Id} it={it} kind="poster" fid={`ideas:${it.Id}`} />
              ))}
            </Row>
          )}
          <div onClickCapture={() => rememberSearch(q)}>
            {q.length > 1 && !!lib.data?.Items.length && (
              <Row key={`l${q}`} id="found" title="In your library" kind="poster">
                {lib.data.Items.map((it) => (
                  <ItemCard key={it.Id} it={it} kind="poster" fid={`found:${it.Id}`} />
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
            {q.length > 1 && lib.isSuccess && !lib.data.Items.length && !ext.isFetching && !more.length && <p className="note">Nothing found for "{q}".</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
