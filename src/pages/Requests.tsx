import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { seerr } from '../api/seerr';
import { RequestCard } from '../components/RequestCard';
import { ErrorState, Spinner } from '../components/Status';
import { SeerrConnect, useSeerrUser } from '../lib/useSeerr';

export default function Requests() {
  const me = useSeerrUser();
  const [all, setAll] = useState(false);
  const q = useQuery({
    queryKey: ['seerr', 'requests', all ? 'all' : me.data?.id, 60],
    queryFn: () => seerr.requests(all ? undefined : me.data!.id, 60),
    enabled: !!me.data,
  });
  return (
    <div className="page">
      <div className="page__head">
        <h1>Requests</h1>
        {me.data && (
          <div className="toolbar">
            <button className={`chip ${!all ? 'chip--on' : ''}`} onClick={() => setAll(false)}>
              Mine
            </button>
            <button className={`chip ${all ? 'chip--on' : ''}`} onClick={() => setAll(true)}>
              Everyone
            </button>
          </div>
        )}
      </div>
      {me.isLoading ? (
        <Spinner />
      ) : me.error ? (
        <ErrorState error={me.error} retry={() => me.refetch()} />
      ) : !me.data ? (
        <SeerrConnect />
      ) : q.isLoading ? (
        <Spinner />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => q.refetch()} />
      ) : (
        <div className="grid grid--land">
          {q.data?.results.map((r) => (
            <RequestCard key={r.id} req={r} showUser={all} />
          ))}
          {!q.data?.results.length && <p className="empty">No requests yet. Find something in Discover.</p>}
        </div>
      )}
    </div>
  );
}
