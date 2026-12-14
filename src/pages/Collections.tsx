import { ItemGrid } from './Library';
import { HolidayTiles } from './Holiday';
import { GenreTiles } from './Genres';

export default function Collections() {
  return (
    <div className="page">
      <div className="page__head">
        <h1>Collections</h1>
      </div>
      <h2 className="hol__h">Holiday collections</h2>
      <HolidayTiles wrap />
      <h2 className="hol__h hol__h--below">By genre</h2>
      <GenreTiles />
      <h2 className="hol__h hol__h--below">Your collections</h2>
      <ItemGrid keyBase={['collections']} query={{ includeItemTypes: 'BoxSet', recursive: true, sortBy: 'SortName', sortOrder: 'Ascending' }} />
    </div>
  );
}
