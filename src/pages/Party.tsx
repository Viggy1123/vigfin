import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, backdropImage, episodeLabel, posterImage, TICKS_PER_SEC, type Item } from '../api/jellyfin';
import { PartyPanel } from '../components/PartyPanel';
import { IParty, IPause, IPlay } from '../components/Icons';
import { Img } from '../components/Img';
import { Spinner } from '../components/Status';
import { clock, control, joinParty, mayControl, myParties, names, peekParty, positionAt, useParty, type PartySummary } from '../lib/party';

const titleOf = (it?: Item) => (it ? (it.Type === 'Episode' ? `${it.SeriesName} · ${episodeLabel(it)}` : it.Name) : '');
const useItem = (id?: string) => useQuery({ queryKey: ['item', id], queryFn: () => api.item(id!), enabled: !!id }).data;

export default function PartyPage() {
  const { code } = useParams();
  const party = useParty();
  if (party.status !== 'off' && party.status !== 'connecting' && (!code || code === party.info.code)) return <Companion />;
  return code ? <Join code={code.replace(/\D/g, '')} /> : <Enter />;
}

function Join({ code }: { code: string }) {
  const nav = useNavigate();
  const room = useQuery({ queryKey: ['party', code], queryFn: () => peekParty(code), retry: false, refetchInterval: 5000, gcTime: 0 });
  const item = useItem(room.data?.item);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async (watch: boolean) => {
    setBusy(true);
    setErr('');
    try {
      await joinParty(code, watch);
      if (watch) nav(`/play/${room.data!.item}`, { replace: true });
    } catch (e) {
      setErr(e instanceof Error ? e.message : '');
      setBusy(false);
    }
  };
  if (room.isLoading) return <Spinner full />;
  if (!room.data)
    return (
      <div className="page party">
        <h1>Watch party</h1>
        <p className="party__p">{room.error?.message}</p>
        <button className="btn" onClick={() => nav('/party', { replace: true })}>
          Enter another code
        </button>
      </div>
    );
  const r = room.data;
  return (
    <div className="page party party--join">
      <div className="party__art">{item && <Img src={backdropImage(item, 1280) ?? posterImage(item, 500)} eager />}</div>
      <p className="party__k">{r.host ? `${r.host} invited you to a watch party` : 'You are invited to a watch party'}</p>
      <h1>{titleOf(item) || 'Watch party'}</h1>
      <p className="party__p">
        {r.names.length ? `${names(r.names)} ${r.names.length === 1 ? 'is' : 'are'} here. ` : 'Nobody is here right now. '}
        {!r.started ? "It hasn't started yet." : r.phase === 'paused' ? 'It is paused.' : 'It is playing now, and you will join at the same spot.'}
      </p>
      <div className="actions">
        <button className="btn btn--play" disabled={busy} onClick={() => go(true)}>
          <IPlay /> Join and watch
        </button>
        <button className="btn" disabled={busy} onClick={() => go(false)}>
          Chat only
        </button>
      </div>
      <p className="party__hint">Chat only is for when you watch on a TV and want to type on this device.</p>
      {err && <p className="party__err">{err}</p>}
    </div>
  );
}

function Enter() {
  const nav = useNavigate();
  const [code, setCode] = useState('');
  const mine = useQuery({ queryKey: ['party', 'mine'], queryFn: myParties, retry: false, refetchInterval: 5000, gcTime: 0 });
  return (
    <div className="page party">
      <h1>Watch party</h1>
      <p className="party__p">Watch in step with friends, wherever they are, with chat and reactions.</p>
      <form
        className="party__form"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.length === 6) nav(`/party/${code}`);
        }}
      >
        <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="off" placeholder="Party code" aria-label="Party code" />
        <button className="btn btn--grad" disabled={code.length !== 6}>
          Join
        </button>
      </form>
      {mine.data?.map((r) => (
        <Mine key={r.code} r={r} />
      ))}
      {mine.error && <p className="party__err">{mine.error.message}</p>}
      <p className="party__hint">
        To start one, open a movie or episode and press <IParty />.
      </p>
    </div>
  );
}

function Mine({ r }: { r: PartySummary }) {
  const nav = useNavigate();
  const item = useItem(r.item);
  return (
    <button className="party__mine" onClick={() => nav(`/party/${r.code}`)}>
      <span>
        <b>{titleOf(item) || 'Watch party'}</b>
        <small>with {names(r.names)}</small>
      </span>
      <span className="btn btn--grad">Rejoin</span>
    </button>
  );
}

/** In the party without the video: chat, reactions and play/pause for whatever screen the movie is on. */
function Companion() {
  const party = useParty();
  const nav = useNavigate();
  const item = useItem(party.state.item);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  const s = party.state;
  const total = (item?.RunTimeTicks ?? 0) / TICKS_PER_SEC;
  const at = Math.min(total || Infinity, positionAt(s, clock.now()));
  const paused = s.phase === 'paused';
  return (
    <div className="page party party--companion">
      <div className="party__now">
        <button className="iconbtn iconbtn--lg" disabled={!mayControl(party) || party.status !== 'on'} onClick={() => control(paused ? { t: 'play' } : { t: 'pause', pos: at })} aria-label={paused ? 'Play for everyone' : 'Pause for everyone'}>
          {paused ? <IPlay /> : <IPause />}
        </button>
        <span className="party__title">
          <b>{titleOf(item)}</b>
          <i>
            <i style={{ transform: `scaleX(${total ? at / total : 0})` }} />
          </i>
        </span>
        <button className="btn" onClick={() => nav(`/play/${s.item}`)}>
          Watch here
        </button>
      </div>
      <PartyPanel party={party} />
    </div>
  );
}
