import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { type SeerrResult } from '../api/seerr';
import { FEEDS, MOVIE_ROWS, TV_ROWS } from '../lib/seerrFeeds';
import { SeerrCard } from '../components/Cards';
import { Row } from '../components/Row';
import { HolidayTiles } from './Holiday';
import { ErrorState, Spinner } from '../components/Status';
import { SeerrConnect, useSeerrUser } from '../lib/useSeerr';

/** One discover row. Rows further down only fetch once they get near the screen. */
function SRow({ k, eager }: { k: string; eager: boolean }) {
  const feed = FEEDS[k];
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(eager);
  useEffect(() => {
    if (near || !ref.current) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setNear(true), { rootMargin: '600px 0px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [near]);
  const q = useQuery({ queryKey: ['seerr', 'discover', k], queryFn: () => feed.fn(1), staleTime: 30 * 60_000, enabled: near });
  const list = (q.data?.results ?? []).filter((r: SeerrResult) => r.mediaType !== 'person' && (!feed.only || r.mediaType === feed.only));
  // a service or genre with nothing in it is left out rather than shown empty
  if (q.isSuccess && !list.length) return null;
  return (
    <div ref={ref}>
      <Row title={feed.title} loading={!q.isSuccess && !q.isError} href={`/explore/${k}`}>
        {list.map((r) => (
          <SeerrCard key={r.mediaType + r.id} r={r} />
        ))}
      </Row>
    </div>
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
      <div className="tabs discover__tabs">
        <Link to="/discover/movie" replace className={`tab${tv ? '' : ' tab--on'}`}>Movies</Link>
        <Link to="/discover/tv" replace className={`tab${tv ? ' tab--on' : ''}`}>TV Shows</Link>
      </div>
      {!me.data ? (
        <SeerrConnect />
      ) : (
        <>
          {!tv && (
            <section className="row">
              <header className="row__head"><h2>Holiday collections</h2></header>
              <HolidayTiles />
            </section>
          )}
          {(tv ? TV_ROWS : MOVIE_ROWS).map((k, i) => <SRow key={k} k={k} eager={i < 3} />)}
        </>
      )}
    </div>
  );
}
