import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api, type Item } from '../api/jellyfin';
import { PosterCard } from '../components/Cards';
import { ErrorState, Spinner } from '../components/Status';
import { VirtualGrid } from '../components/VirtualGrid';

const PAGE = 120;
const SORTS: Record<string, { label: string; by: string; order: 'Ascending' | 'Descending' }> = {
  name: { label: 'Name', by: 'SortName', order: 'Ascending' },
  added: { label: 'Date added', by: 'DateCreated,SortName', order: 'Descending' },
  released: { label: 'Release date', by: 'PremiereDate,SortName', order: 'Descending' },
  rating: { label: 'Rating', by: 'CommunityRating,SortName', order: 'Descending' },
  random: { label: 'Random', by: 'Random', order: 'Ascending' },
};

export function ItemGrid({ query, keyBase }: { query: Record<string, string | boolean | number>; keyBase: unknown[] }) {
  const q = useInfiniteQuery({
    queryKey: [...keyBase, query],
    queryFn: ({ pageParam, signal }) => api.items({ ...query, startIndex: pageParam, limit: PAGE }, signal),
    initialPageParam: 0,
    getNextPageParam: (last, all) => {
      const n = all.reduce((s, p) => s + p.Items.length, 0);
      return n < last.TotalRecordCount ? n : undefined;
    },
  });
  const items = useMemo(() => q.data?.pages.flatMap((p) => p.Items) ?? [], [q.data]);
  const total = q.data?.pages[0]?.TotalRecordCount ?? 0;
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  if (!total) return <p className="empty">Nothing here yet.</p>;
  return (
    <VirtualGrid<Item>
      items={items}
      total={total}
      minColWidth={150}
      aspect={1.5}
      render={(it) => (it ? <PosterCard it={it} /> : <div className="card card--poster card--skeleton"><div className="card__art" /></div>)}
      onNeedMore={() => {
        if (q.hasNextPage && !q.isFetchingNextPage) q.fetchNextPage();
      }}
    />
  );
}

export default function Library() {
  const { id = '' } = useParams();
  const lib = useQuery({ queryKey: ['item', id], queryFn: () => api.item(id) });
  const [sort, setSort] = useState('name');
  const [unplayed, setUnplayed] = useState(false);
  const type = lib.data?.CollectionType === 'tvshows' ? 'Series' : lib.data?.CollectionType === 'boxsets' ? 'BoxSet' : 'Movie';
  const s = SORTS[sort];
  const query = { parentId: id, includeItemTypes: type, recursive: true, sortBy: s.by, sortOrder: s.order, ...(unplayed ? { filters: 'IsUnplayed' } : {}) };

  return (
    <div className="page">
      <div className="page__head">
        <h1>{lib.data?.Name ?? ''}</h1>
        <div className="toolbar">
          <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
            {Object.entries(SORTS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
          <button className={`chip ${unplayed ? 'chip--on' : ''}`} onClick={() => setUnplayed((u) => !u)}>
            Unwatched
          </button>
        </div>
      </div>
      {lib.data && <ItemGrid query={query} keyBase={['library', id]} />}
    </div>
  );
}
