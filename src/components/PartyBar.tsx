import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { leaveParty, onPartyEvent, resumeParty, useParty } from '../lib/party';
import { showMessage } from '../lib/remote';
import { IParty } from './Icons';
import './party.css';

/** Reminder on every page outside the player that the party goes on, and the way back. */
export function PartyBar() {
  const party = useParty();
  const nav = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    resumeParty();
    return onPartyEvent((e) => e.type === 'over' && showMessage('Watch party', e.why, 6000));
  }, []);
  if (party.status === 'off' || party.status === 'connecting' || /^\/(play|live|party)(\/|$)/.test(pathname)) return null;
  const n = new Set(party.members.filter((m) => m.online).map((m) => m.user)).size;
  return (
    <div className="pbar">
      <IParty />
      <button className="pbar__go" onClick={() => nav(`/play/${party.state.item}`)}>
        <b>Watch party</b>
        <small>{party.status === 'lost' ? 'Reconnecting' : `${n} ${n === 1 ? 'person' : 'people'}`}</small>
      </button>
      <button className="btn btn--grad" onClick={() => nav(`/play/${party.state.item}`)}>
        Back to it
      </button>
      <button className="btn" onClick={leaveParty}>
        Leave
      </button>
    </div>
  );
}
