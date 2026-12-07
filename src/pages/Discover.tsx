import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { seerr, type Paged, type SeerrResult } from '../api/seerr';
import { SeerrCard } from '../components/Cards';
import { Row } from '../components/Row';
import { ErrorState, Spinner } from '../components/Status';
import { SeerrConnect, useSeerrUser } from '../lib/useSeerr';

function SRow({ title, k, fn, filter }: { title: string; k: string; fn: () => Promise<Paged<SeerrResult>>; filter?: 'movie' | 'tv' }) {
  const q = useQuery({ queryKey: ['seerr', 'discover', k], queryFn: fn, staleTime: 30 * 60_000 });
  const list = (q.data?.results ?? []).filter((r) => r.mediaType !== 'person' && (!filter || r.mediaType === filter));
  return (
    <Row title={title} loading={q.isLoading}>
      {list.map((r) => (
        <SeerrCard key={r.id} r={r} />
      ))}
    </Row>
  );
}

export default function Discover() {
  const { type } = useParams();
  const me = useSeerrUser();
  const tv = type === 'tv';
  if (me.isLoading) return <Spinner />;
  if (me.error) return <ErrorState error={me.error} />;
  return (
    <div className="page">
      <div className="page__head">
        <h1>{tv ? 'TV Shows' : 'Movies'}</h1>
      </div>
      {!me.data ? (
        <SeerrConnect />
      ) : tv ? (
        <>
          <SRow title="Trending shows this week" k="trending-tv" fn={() => seerr.trending()} filter="tv" />
          <SRow title="Popular shows" k="tv" fn={() => seerr.tv()} />
          <SRow title="Popular shows, page 2" k="tv2" fn={() => seerr.tv(2)} />
          <SRow title="Upcoming shows" k="upcoming-tv" fn={() => seerr.upcomingTv()} />
        </>
      ) : (
        <>
          <SRow title="Trending movies this week" k="trending-movie" fn={() => seerr.trending()} filter="movie" />
          <SRow title="Popular movies" k="movies" fn={() => seerr.movies()} />
          <SRow title="Popular movies, page 2" k="movies2" fn={() => seerr.movies(2)} />
          <SRow title="Upcoming movies" k="upcoming-movies" fn={() => seerr.upcomingMovies()} />
        </>
      )}
    </div>
  );
}
