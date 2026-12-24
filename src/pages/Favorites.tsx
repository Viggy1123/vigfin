import { useQueries, useQuery } from '@tanstack/react-query';
import { api } from '../api/jellyfin';
import { LandscapeCard, PosterCard } from '../components/Cards';
import { IHeart } from '../components/Icons';
import { Row } from '../components/Row';
import { Empty, ErrorState, Spinner } from '../components/Status';

const TYPES = [
  { type: 'Movie', title: 'Movies', land: false },
  { type: 'Series', title: 'Shows', land: false },
  { type: 'Episode', title: 'Episodes', land: true },
  { type: 'BoxSet', title: 'Collections', land: false },
];

const favorites = (type: string) => ({
  queryKey: ['favorites', type],
  queryFn: () => api.items({ filters: 'IsFavorite', includeItemTypes: type, recursive: true, sortBy: 'SortName', limit: 100 }),
});

function FavRow({ type, title, land }: (typeof TYPES)[number]) {
  const q = useQuery(favorites(type));
  if (!q.data?.Items.length) return null;
  return (
    <Row title={title} kind={land ? 'land' : 'poster'}>
      {q.data.Items.map((it) => (land ? <LandscapeCard key={it.Id} it={it} /> : <PosterCard key={it.Id} it={it} />))}
    </Row>
  );
}

export default function Favorites() {
  const all = useQueries({ queries: TYPES.map((t) => favorites(t.type)) });
  return (
    <div className="page">
      <div className="page__head">
        <h1>Favorites</h1>
      </div>
      {all.some((q) => q.isLoading) ? (
        <Spinner />
      ) : all.every((q) => q.error) ? (
        <ErrorState error={all[0].error} retry={() => all.forEach((q) => q.refetch())} />
      ) : all.every((q) => !q.data?.Items.length) ? (
        <Empty icon={<IHeart />} title="No favorites yet" text="Tap the heart on any movie or show to keep it here." />
      ) : (
        TYPES.map((t) => <FavRow key={t.type} {...t} />)
      )}
    </div>
  );
}
