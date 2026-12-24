import { useMemo, useRef, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api, type Item } from '../../api/jellyfin';
import { useAutoFocus } from '../focus';
import { Grid, ItemCard, Menu, Spinner } from '../ui';

const PAGE = 105;
const SORTS = [
  { label: 'Name', by: 'SortName', order: 'Ascending' },
  { label: 'Date added', by: 'DateCreated,SortName', order: 'Descending' },
  { label: 'Release date', by: 'PremiereDate,SortName', order: 'Descending' },
  { label: 'Rating', by: 'CommunityRating,SortName', order: 'Descending' },
];
// kept while the app is open, so Back from a movie returns to the same list
const kept: Record<string, { sort: number; unplayed: boolean }> = {};

/** Movies, TV Shows, a collection, or the watchlist: one poster grid. */
export default function Library() {
  const { id = '' } = useParams();
  const { pathname } = useLocation();
  const watchlist = pathname === '/watchlist';
  const collection = pathname.startsWith('/collection/');
  const [o, setO] = useState(() => kept[pathname] ?? { sort: watchlist ? 1 : collection ? 2 : 0, unplayed: false });
  const [menu, setMenu] = useState(false);
  const lib = useQuery({ queryKey: ['item', id], queryFn: () => api.item(id), enabled: !!id });
  const type = lib.data?.CollectionType === 'tvshows' ? 'Series' : 'Movie';
  const s = SORTS[o.sort];
  const query = {
    ...(watchlist ? { includeItemTypes: 'Movie,Series', recursive: true } : collection ? { parentId: id } : { parentId: id, includeItemTypes: type, recursive: true }),
    filters: [watchlist && 'Likes', o.unplayed && 'IsUnplayed'].filter(Boolean).join(',') || undefined,
    sortBy: s.by,
    sortOrder: s.order,
  };
  const q = useInfiniteQuery({
    queryKey: ['tv', watchlist ? 'watchlist' : 'library', query],
    queryFn: ({ pageParam, signal }) => api.items({ ...query, startIndex: pageParam, limit: PAGE }, signal),
    initialPageParam: 0,
    getNextPageParam: (last, all) => {
      const n = all.reduce((a, p) => a + p.Items.length, 0);
      return n < last.TotalRecordCount && last.Items.length ? n : undefined;
    },
    enabled: watchlist || !!lib.data,
  });
  const items = useMemo(() => q.data?.pages.flatMap((p) => p.Items) ?? [], [q.data]);
  const total = q.data?.pages[0]?.TotalRecordCount ?? 0;
  // only the first time: changing the sort or filter leaves you on that button
  const seen = useRef(false);
  if (q.data) seen.current = true;
  useAutoFocus(seen.current);
  const set = (n: typeof o) => {
    kept[pathname] = n;
    setO(n);
  };
  return (
    <div className="page">
      <div className="view">
        <div data-scroll="center" className="scroller">
          <div className="head" data-row>
            <h1>{watchlist ? 'Watchlist' : (lib.data?.Name ?? '')}</h1>
            {q.data && <span className="head__n">{total.toLocaleString()}</span>}
            <button className="btn btn--s" onClick={() => setMenu(true)}>
              Sort: {s.label}
            </button>
            <button className={`btn btn--s ${o.unplayed ? 'btn--on' : ''}`} onClick={() => set({ ...o, unplayed: !o.unplayed })}>
              Unwatched only
            </button>
          </div>
          {q.isPending ? (
            <Spinner />
          ) : q.error ? (
            <p className="note">Could not load this list.</p>
          ) : !total ? (
            <p className="note">{watchlist && !o.unplayed ? 'Your watchlist is empty. Add a movie or show from its page.' : o.unplayed ? "You're all caught up." : 'Nothing here yet.'}</p>
          ) : (
            <Grid<Item>
              key={JSON.stringify(query)}
              src={{ items, total, more: () => q.hasNextPage && !q.isFetchingNextPage && q.fetchNextPage() }}
              render={(it, i) => <ItemCard key={it.Id} it={it} kind="poster" fid={`grid:${i}`} first={i === 0} />}
            />
          )}
        </div>
      </div>
      {menu && (
        <Menu
          title="Sort by"
          onClose={() => setMenu(false)}
          options={SORTS.map((x, i) => ({ label: x.label, on: i === o.sort, pick: () => (set({ ...o, sort: i }), setMenu(false)) }))}
        />
      )}
    </div>
  );
}
