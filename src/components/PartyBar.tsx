import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { leaveParty, myParties, onPartyEvent, resumeParty, useParty } from '../lib/party';
import { timeLeft, titleOf, useItem, useSeconds } from '../lib/partyPlan';
import { showMessage } from '../lib/remote';
import { useVoice } from '../lib/voice';
import { IClose, IParty } from './Icons';
import { MicButton } from './PartyVoice';
import './party.css';

/** Reminder on every page outside the player that the party goes on, and the way back. */
export function PartyBar() {
  const party = useParty();
  const voice = useVoice();
  const nav = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    resumeParty();
    return onPartyEvent((e) => e.type === 'over' && showMessage('Watch party', e.why, 6000));
  }, []);
  if (/^\/(play|live|party)(\/|$)/.test(pathname)) return null;
  if (party.status === 'off') return <Soon />;
  if (party.status === 'connecting') return null;
  const to = party.state.item ? `/play/${party.state.item}` : '/party';
  const n = new Set(party.members.filter((m) => m.online).map((m) => m.user)).size;
  return (
    <div className="pbar">
      <IParty />
      <button className="pbar__go" onClick={() => nav(to)}>
        <b>Watch party</b>
        <small>{party.status === 'lost' ? 'Reconnecting' : `${n} ${n === 1 ? 'person' : 'people'}${party.state.item ? '' : ', nothing picked yet'}`}</small>
      </button>
      {voice.status === 'on' && <MicButton />}
      <button className="btn btn--grad" onClick={() => nav(to)}>
        Back to it
      </button>
      <button className="btn" onClick={leaveParty}>
        Leave
      </button>
    </div>
  );
}

const REMIND = 15 * 60_000;
const LATE = 10 * 60_000;
let dismissed = '';

/** A planned party this person said yes to is about to start. */
function Soon() {
  const nav = useNavigate();
  const [, hide] = useState(0);
  const mine = useQuery({ queryKey: ['party', 'mine'], queryFn: myParties, retry: false, refetchInterval: 60_000, staleTime: 30_000 });
  const left = (at = 0) => at - Date.now();
  const next = mine.data?.filter((r) => r.startsAt && r.coming && left(r.startsAt) < REMIND && left(r.startsAt) > -LATE && r.code !== dismissed).sort((a, b) => a.startsAt! - b.startsAt!)[0];
  const item = useItem(next?.item).data;
  useSeconds(!!mine.data?.some((r) => r.startsAt && r.coming && left(r.startsAt) < REMIND + 120_000));
  if (!next) return null;
  const ms = left(next.startsAt);
  return (
    <div className="pbar" role="status">
      <IParty />
      <button className="pbar__go" onClick={() => nav(`/party/${next.code}`)}>
        <b>{titleOf(item) || 'Watch party'}</b>
        <small>{ms > 0 ? `Starts in ${timeLeft(ms)}` : 'Starting now'}</small>
      </button>
      <button className="btn btn--grad" onClick={() => nav(`/party/${next.code}`)}>
        Join
      </button>
      <button
        className="pq__btn"
        onClick={() => {
          dismissed = next.code;
          hide((n) => n + 1);
        }}
        aria-label="Hide"
      >
        <IClose />
      </button>
    </div>
  );
}
