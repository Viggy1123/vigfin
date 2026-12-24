import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api, type Item } from '../api/jellyfin';
import { PosterCard } from '../components/Cards';
import { Empty, ErrorState, Spinner } from '../components/Status';
import { LETTERS, letterQuery } from '../lib/letters';
import { VirtualGrid } from '../components/VirtualGrid';

const PAGE = 120;
/** Random order comes in one go: the server shuffles again for every request, so pages would repeat and miss titles. */
const RANDOM = 500;
const SORTS: Record<string, { label: string; by: string; order: 'Ascending' | 'Descending' }> = {
  name: { label: 'Name', by: 'SortName', order: 'Ascending' },
  added: { label: 'Date added', by: 'DateCreated,SortName', order: 'Descending' },
  released: { label: 'Release date', by: 'PremiereDate,SortName', order: 'Descending' },
  rating: { label: 'Rating', by: 'CommunityRating,SortName', order: 'Descending' },
  random: { label: 'Random', by: 'Random', order: 'Ascending' },
};

export function ItemGrid({ query, keyBase, empty, onCount }: { query: Record<string, string | boolean | number>; keyBase: unknown[]; empty?: ReactNode; onCount?: (n: number) => void }) {
  const random = query.sortBy === 'Random';
  const q = useInfiniteQuery({
    // apart from the other lists, so marking something watched doesn't shuffle the page again
    queryKey: [...(random ? ['random'] : []), ...keyBase, query],
    queryFn: ({ pageParam, signal }) => api.items({ ...query, startIndex: pageParam, limit: random ? RANDOM : PAGE }, signal),
    staleTime: random ? Infinity : undefined,
    initialPageParam: 0,
    getNextPageParam: (last, all) => {
      if (random || !last.Items.length) return undefined;
      const n = all.reduce((s, p) => s + p.Items.length, 0);
      return n < last.TotalRecordCount ? n : undefined;
    },
  });
  const items = useMemo(() => q.data?.pages.flatMap((p) => p.Items) ?? [], [q.data]);
  // once everything has loaded, count what really came
  const total = q.hasNextPage ? (q.data?.pages[0]?.TotalRecordCount ?? 0) : items.length;
  const count = q.data ? total : undefined;
  useEffect(() => {
    if (count !== undefined) onCount?.(count);
  }, [count, onCount]);
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  if (!total) return empty ?? <Empty title="Nothing here yet" />;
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
  // kept in the address, so Back from a movie returns to the same list
  const [params, setParams] = useSearchParams();
  const sort = SORTS[params.get('sort') ?? ''] ? params.get('sort')! : 'name';
  const genre = params.get('genre') ?? '';
  const letter = params.get('letter');
  const [count, setCount] = useState<number>();
  const unplayed = params.has('unwatched');
  const set = (k: string, v: string | null) =>
    setParams(
      (p) => {
        if (v === null) p.delete(k);
        else p.set(k, v);
        return p;
      },
      { replace: true },
    );
  // a library made for both kinds has no type of its own
  const type = lib.data?.CollectionType === 'tvshows' ? 'Series' : lib.data?.CollectionType === 'boxsets' ? 'BoxSet' : lib.data?.CollectionType ? 'Movie' : 'Movie,Series';
  const s = SORTS[sort];
  const query = { parentId: id, includeItemTypes: type, recursive: true, sortBy: s.by, sortOrder: s.order, ...(unplayed ? { filters: 'IsUnplayed' } : {}), ...(genre ? { genres: genre } : {}), ...letterQuery(letter) };
  const genres = useQuery({ queryKey: ['genres', id, type], queryFn: () => api.genres({ parentId: id, includeItemTypes: type }), enabled: !!lib.data, staleTime: 10 * 60_000 });
  // letters only help once there is a lot to scroll through
  const [big, setBig] = useState(!!letter);
  const onCount = useCallback(
    (n: number) => {
      setCount(n);
      if (n > 60) setBig(true);
    },
    [],
  );

  const empty =
    genre || letter ? (
      <div className="nothing">
        <b>Nothing matches</b>
        <p>{[letter && (letter === '#' ? 'Starts with a number' : `Starts with ${letter}`), genre, unplayed && 'Unwatched'].filter(Boolean).join(' · ')}</p>
        <button className="btn" onClick={() => setParams(sort === 'name' ? {} : { sort }, { replace: true })}>
          Clear filters
        </button>
      </div>
    ) : unplayed ? (
      <Empty title="You're all caught up" text="Everything here has been watched." />
    ) : undefined;

  return (
    <div className="page">
      <div className="page__head">
        <h1>
          {lib.data?.Name ?? ''} {count ? <small className="page__count">{count.toLocaleString()}</small> : null}
        </h1>
        <div className="toolbar">
          <select value={sort} onChange={(e) => set('sort', e.target.value === 'name' ? null : e.target.value)} aria-label="Sort">
            {Object.entries(SORTS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
          {(genres.data?.length ?? 0) > 1 && (
            <select value={genre} onChange={(e) => set('genre', e.target.value || null)} aria-label="Genre">
              <option value="">Genre</option>
              {genres.data!.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          )}
          <button className={`chip ${unplayed ? 'chip--on' : ''}`} onClick={() => set('unwatched', unplayed ? null : '1')}>
            Unwatched
          </button>
        </div>
      </div>
      {big && (
        <div className="letters" role="group" aria-label="First letter">
          {LETTERS.map((l) => (
            <button key={l} className={l === letter ? 'on' : ''} aria-pressed={l === letter} aria-label={l === '#' ? 'Numbers' : l} onClick={() => set('letter', l === letter ? null : l)}>
              {l}
            </button>
          ))}
        </div>
      )}
      {lib.error && <ErrorState error={lib.error} retry={() => lib.refetch()} />}
      {lib.data && <ItemGrid query={query} keyBase={['library', id]} onCount={onCount} empty={empty} />}
    </div>
  );
}
