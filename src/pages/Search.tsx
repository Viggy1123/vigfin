import { useDeferredValue, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/jellyfin';
import { seerr } from '../api/seerr';
import { PosterCard, SeerrCard } from '../components/Cards';
import { Row } from '../components/Row';
import { useSeerrUser } from '../lib/useSeerr';

export default function Search() {
  const [term, setTerm] = useState('');
  const q = useDeferredValue(term.trim());
  const me = useSeerrUser();
  const lib = useQuery({
    queryKey: ['search', q],
    queryFn: ({ signal }) => api.items({ searchTerm: q, includeItemTypes: 'Movie,Series,BoxSet,Person', recursive: true, limit: 40 }, signal),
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
          <Row title="In your library" loading={lib.isLoading}>
            {lib.data?.Items.map((it) => <PosterCard key={it.Id} it={it} />)}
          </Row>
          {me.data && (
            <Row title="Request something new" loading={ext.isLoading}>
              {extList.map((r) => (
                <SeerrCard key={`${r.mediaType}${r.id}`} r={r} />
              ))}
            </Row>
          )}
        </>
      )}
    </div>
  );
}
