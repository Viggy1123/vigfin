import { ItemGrid } from './Library';
import { HolidayTiles } from './Holiday';

export default function Collections() {
  return (
    <div className="page">
      <div className="page__head">
        <h1>Collections</h1>
      </div>
      <ItemGrid keyBase={['collections']} query={{ includeItemTypes: 'BoxSet', recursive: true, sortBy: 'SortName', sortOrder: 'Ascending' }} />
      <h2 className="hol__h hol__h--below">Holiday collections</h2>
      <HolidayTiles wrap />
    </div>
  );
}
