import { useParty } from '../lib/party';
import { IParty } from './Icons';
import { openPartySheet } from './PartySheet';

export function PartyStart({ item, className }: { item?: string; className: string }) {
  const party = useParty();
  if (!item) return null;
  const label = party.status === 'off' ? 'Start a watch party' : 'Add to your watch party';
  return (
    <button className={className} title={label} aria-label={label} onClick={() => openPartySheet(item)}>
      <IParty />
    </button>
  );
}
