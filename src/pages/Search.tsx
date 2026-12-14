import { useDeferredValue, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/jellyfin';
import { seerr, SeerrError } from '../api/seerr';
import { PosterCard, SeerrCard } from '../components/Cards';
import { Row } from '../components/Row';
import { useSeerrUser } from '../lib/useSeerr';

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
  return (
    <div className="page">
      <input className="search" autoFocus placeholder="Search movies, shows, people" value={term} onChange={(e) => setTerm(e.target.value)} type="search" />
      {q.length > 1 && (
        <>
          {(lib.isLoading || !!lib.data?.Items.length) && (
            <Row title="In your library" loading={lib.isLoading}>
              {lib.data?.Items.map((it) => <PosterCard key={it.Id} it={it} />)}
            </Row>
          )}
          {me.data && (
            <Row title="Request something new" loading={ext.isLoading}>
              {extList.map((r) => (
                <SeerrCard key={`${r.mediaType}${r.id}`} r={r} />
              ))}
            </Row>
          )}
          {me.data && ext.isError && <p className="search__none">Couldn't search Seerr ({ext.error instanceof SeerrError ? `error ${ext.error.status}` : ext.error.message}). <button className="pm__link" onClick={() => ext.refetch()}>Try again</button></p>}
          {me.data && ext.isSuccess && !extList.length && <p className="search__none">Nothing to request for "{q}".</p>}
          {!!people.data?.Items.length && (
            <Row title="People">
              {people.data.Items.map((it) => <PosterCard key={it.Id} it={it} />)}
            </Row>
          )}
          {lib.isSuccess && people.isSuccess && !lib.data.Items.length && !people.data.Items.length && !me.data && <p className="search__none">Nothing found for "{q}".</p>}
        </>
      )}
    </div>
  );
}
