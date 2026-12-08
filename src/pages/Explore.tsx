import { useMemo } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { seerr, type Paged, type SeerrResult } from '../api/seerr';
import { SeerrCard } from '../components/Cards';
import { ErrorState, Spinner } from '../components/Status';
import { VirtualGrid } from '../components/VirtualGrid';
import { SeerrConnect, useSeerrUser } from '../lib/useSeerr';

type Feed = { title: string; fn: (page: number) => Promise<Paged<SeerrResult>>; only?: 'movie' | 'tv' };
/** Every Seerr discover row that can be expanded into an endless grid. */
export const FEEDS: Record<string, Feed> = {
  'trending-movie': { title: 'Trending movies this week', fn: seerr.trending, only: 'movie' },
  'trending-tv': { title: 'Trending shows this week', fn: seerr.trending, only: 'tv' },
  trending: { title: 'Trending', fn: seerr.trending },
  movies: { title: 'Popular movies', fn: seerr.movies },
  tv: { title: 'Popular shows', fn: seerr.tv },
  'upcoming-movies': { title: 'Upcoming movies', fn: seerr.upcomingMovies },
  'upcoming-tv': { title: 'Upcoming shows', fn: seerr.upcomingTv },
};

export default function Explore() {
  const { key = '' } = useParams();
  const feed = FEEDS[key];
  const me = useSeerrUser();
  const q = useInfiniteQuery({
    queryKey: ['seerr', 'explore', key],
    queryFn: ({ pageParam }) => feed.fn(pageParam),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < Math.min(last.totalPages, 500) ? last.page + 1 : undefined),
    enabled: !!feed && !!me.data,
    staleTime: 30 * 60_000,
  });
  const items = useMemo(() => {
    const seen = new Set<string>();
    const out: SeerrResult[] = [];
    for (const p of q.data?.pages ?? [])
      for (const r of p.results) {
        const id = r.mediaType + r.id;
        if (r.mediaType === 'person' || (feed?.only && r.mediaType !== feed.only) || seen.has(id)) continue;
        seen.add(id);
        out.push(r);
      }
    return out;
  }, [q.data, feed]);

  if (!feed) return <Navigate to="/" replace />;
  if (me.isLoading || q.isLoading) return <Spinner />;
  if (!me.data) return <div className="page"><SeerrConnect /></div>;
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  // Pretend a few more cells exist while another page can load, so the grid keeps asking for more.
  const total = items.length + (q.hasNextPage ? 12 : 0);
  return (
    <div className="page">
      <div className="page__head">
        <h1>{feed.title}</h1>
      </div>
      <VirtualGrid<SeerrResult>
        items={items}
        total={total}
        minColWidth={150}
        aspect={1.5}
        render={(r) => (r ? <SeerrCard r={r} /> : <div className="card card--poster card--skeleton"><div className="card__art" /></div>)}
        onNeedMore={() => {
          if (q.hasNextPage && !q.isFetchingNextPage) q.fetchNextPage();
        }}
      />
    </div>
  );
}
