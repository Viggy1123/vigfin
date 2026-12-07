import { ItemGrid } from './Library';

// Watchlist uses Jellyfin's per-user "Likes" flag, the same storage KefinTweaks' watchlist uses,
// so items added here show up in the classic web UI watchlist too (and vice versa).
export default function Watchlist() {
  return (
    <div className="page">
      <div className="page__head">
        <h1>Watchlist</h1>
      </div>
      <ItemGrid keyBase={['watchlist']} query={{ filters: 'Likes', includeItemTypes: 'Movie,Series,Episode', recursive: true, sortBy: 'DatePlayed,SortName', sortOrder: 'Descending' }} />
    </div>
  );
}
