import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, backdropImage } from '../api/jellyfin';
import { Img } from '../components/Img';
import { ItemGrid } from './Library';

export default function Collection() {
  const { id = '' } = useParams();
  const c = useQuery({ queryKey: ['item', id], queryFn: () => api.item(id) });
  const bd = c.data ? backdropImage(c.data, 1600) : undefined;
  return (
    <div className="page">
      {bd && (
        <div className="collection__hero" aria-hidden>
          <Img src={bd} eager />
        </div>
      )}
      <div className="page__head">
        <h1>{c.data?.Name}</h1>
      </div>
      {c.data?.Overview && <p className="overview overview--narrow">{c.data.Overview}</p>}
      <ItemGrid keyBase={['collection', id]} query={{ parentId: id, sortBy: 'PremiereDate,SortName', sortOrder: 'Ascending' }} />
    </div>
  );
}
