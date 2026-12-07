import { ItemGrid } from './Library';

export default function Collections() {
  return (
    <div className="page">
      <div className="page__head">
        <h1>Collections</h1>
      </div>
      <ItemGrid keyBase={['collections']} query={{ includeItemTypes: 'BoxSet', recursive: true, sortBy: 'SortName', sortOrder: 'Ascending' }} />
    </div>
  );
}
