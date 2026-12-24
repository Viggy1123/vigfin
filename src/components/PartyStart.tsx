import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createParty } from '../lib/party';
import { showMessage } from '../lib/remote';
import { IParty } from './Icons';

/** Starts a party for a movie or episode, from its beginning, and opens it paused so friends can arrive first. */
export function usePartyStart() {
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const start = async (item: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await createParty(item, 0);
      nav(`/play/${item}`);
    } catch (e) {
      showMessage(undefined, e instanceof Error && e.message ? e.message : "The watch party couldn't start.", 5000);
    }
    setBusy(false);
  };
  return { start, busy };
}

export function PartyStart({ item, className }: { item?: string; className: string }) {
  const { start, busy } = usePartyStart();
  if (!item) return null;
  return (
    <button className={className} title="Start a watch party" aria-label="Start a watch party" disabled={busy} onClick={() => start(item)}>
      <IParty />
    </button>
  );
}
