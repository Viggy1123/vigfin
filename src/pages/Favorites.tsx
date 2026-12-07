import { useQuery } from '@tanstack/react-query';
import { api } from '../api/jellyfin';
import { LandscapeCard, PosterCard } from '../components/Cards';
import { Row } from '../components/Row';
import { Spinner } from '../components/Status';

const TYPES = [
  { type: 'Movie', title: 'Movies', land: false },
  { type: 'Series', title: 'Shows', land: false },
  { type: 'Episode', title: 'Episodes', land: true },
  { type: 'BoxSet', title: 'Collections', land: false },
];

function FavRow({ type, title, land }: (typeof TYPES)[number]) {
  const q = useQuery({
    queryKey: ['favorites', type],
    queryFn: () => api.items({ filters: 'IsFavorite', includeItemTypes: type, recursive: true, sortBy: 'SortName', limit: 100 }),
  });
  if (q.isLoading) return <Spinner />;
  if (!q.data?.Items.length) return null;
  return (
    <Row title={title} kind={land ? 'land' : 'poster'}>
      {q.data.Items.map((it) => (land ? <LandscapeCard key={it.Id} it={it} /> : <PosterCard key={it.Id} it={it} />))}
    </Row>
  );
}

export default function Favorites() {
  return (
    <div className="page">
      <div className="page__head">
        <h1>Favorites</h1>
      </div>
      {TYPES.map((t) => (
        <FavRow key={t.type} {...t} />
      ))}
    </div>
  );
}
