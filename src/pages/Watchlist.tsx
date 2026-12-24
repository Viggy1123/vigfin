import { IBookmark } from '../components/Icons';
import { Empty } from '../components/Status';
import { ItemGrid } from './Library';

// Watchlist uses Jellyfin's per-user "Likes" flag, the same storage KefinTweaks' watchlist uses,
// so items added here show up in the classic web UI watchlist too (and vice versa).
export default function Watchlist() {
  return (
    <div className="page">
      <div className="page__head">
        <h1>Watchlist</h1>
      </div>
      <ItemGrid
        keyBase={['watchlist']}
        empty={<Empty icon={<IBookmark />} title="Your watchlist is empty" text="Add a movie or show from its page, or from the menu on its poster." />}
        query={{ filters: 'Likes', includeItemTypes: 'Movie,Series,Episode', recursive: true, sortBy: 'DatePlayed,SortName', sortOrder: 'Descending' }} />
    </div>
  );
}
