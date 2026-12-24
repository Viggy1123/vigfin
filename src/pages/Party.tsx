import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { backdropImage, posterImage, runtime, TICKS_PER_SEC } from '../api/jellyfin';
import { Invite, PartyPanel } from '../components/PartyPanel';
import { Avatar } from '../components/PartyPerson';
import { PickTime } from '../components/PartySheet';
import { IParty, IPause, IPlay } from '../components/Icons';
import { Img } from '../components/Img';
import { Spinner } from '../components/Status';
import { cancelPlan, clock, control, inviteLink, joinParty, mayControl, mayStart, movePlan, myParties, names, peekParty, positionAt, sayComing, useParty, type PartySummary } from '../lib/party';
import { downloadIcs, googleLink, timeLeft, titleOf, useItem, useSeconds, whenLabel, type CalendarEvent } from '../lib/partyPlan';

export default function PartyPage() {
  const { code } = useParams();
  const party = useParty();
  if (party.status !== 'off' && party.status !== 'connecting' && (!code || code === party.info.code)) return <Companion />;
  return code ? <Join code={code.replace(/\D/g, '')} /> : <Enter />;
}

function Join({ code }: { code: string }) {
  const nav = useNavigate();
  const room = useQuery({ queryKey: ['party', code], queryFn: () => peekParty(code), retry: false, refetchInterval: 5000, gcTime: 0 });
  const item = useItem(room.data?.item).data;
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
      <p className="party__k">{r.yours ? 'Your watch party' : r.host ? `${r.host} invited you to a watch party` : 'You are invited to a watch party'}</p>
      <h1>{titleOf(item) || 'Watch party'}</h1>
      {r.startsAt ? <Plan r={r} length={(item?.RunTimeTicks ?? 0) / TICKS_PER_SEC} title={titleOf(item) || 'Movie'} /> : null}
      <p className="party__p">
        {r.names.length ? `${names(r.names)} ${r.names.length === 1 ? 'is' : 'are'} here. ` : 'Nobody is here right now. '}
        {r.startsAt ? '' : !r.started ? "It hasn't started yet." : r.phase === 'paused' ? 'It is paused.' : 'It is playing now, and you will join at the same spot.'}
      </p>
      <div className="actions">
        <button className="btn btn--play" disabled={busy} onClick={() => go(true)}>
          <IPlay /> {r.startsAt ? 'Join early' : 'Join and watch'}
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

/** For a party that is still to come: when, who, and what to do until then. */
function Plan({ r, length, title }: { r: PartySummary; length: number; title: string }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [move, setMove] = useState(false);
  const [cancel, setCancel] = useState(false);
  useSeconds(true);
  const at = r.startsAt!;
  const left = at - Date.now();
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr('');
    try {
      await fn();
      setMove(false);
      await qc.invalidateQueries({ queryKey: ['party'] });
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  };
  const [url, setUrl] = useState('');
  useEffect(() => void inviteLink(r.code).then((l) => setUrl(l.url)), [r.code]);
  const event: CalendarEvent = { title, at, length: length || 7200, code: r.code, url };
  return (
    <div className="plan">
      <div className="plan__when">
        <b role="timer">{left > 0 ? timeLeft(left) : "It's time"}</b>
        <span>
          {whenLabel(at)}
          {length > 0 && <small>{runtime(length * TICKS_PER_SEC)}, ends around {new Date(at + length * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</small>}
        </span>
      </div>
      <div className="plan__who">
        {r.going.map((n, i) => (
          <Avatar key={n + i} user={n} name={n} />
        ))}
        <span>{r.going.length ? `${names(r.going)} ${r.going.length === 1 ? 'is' : 'are'} coming` : 'Nobody has said yes yet'}</span>
      </div>
      {!r.yours && (
        <button className={`btn ${r.coming ? '' : 'btn--grad'}`} disabled={busy} onClick={() => run(() => sayComing(r.code, !r.coming))}>
          {r.coming ? "I can't make it after all" : "I'm coming"}
        </button>
      )}
      {r.yours && <Invite code={r.code} big />}
      <div className="plan__links">
        <a className="pm__link" href={googleLink(event)} target="_blank" rel="noopener noreferrer">
          Google Calendar
        </a>
        <button className="pm__link" onClick={() => downloadIcs(event)}>
          Apple or other calendar
        </button>
        {r.yours && (
          <>
            <button className="pm__link" onClick={() => setMove((x) => !x)}>
              Change the time
            </button>
            <button className="pm__link" onClick={() => setCancel(true)}>
              Cancel the party
            </button>
          </>
        )}
      </div>
      {move && <PickTime busy={busy} label="Move to" start={at} onPick={(t) => run(() => movePlan(r.code, t))} />}
      {cancel && (
        <p className="plan__sure">
          The invite stops working for everyone.
          <button className="btn btn--danger" disabled={busy} onClick={() => run(async () => (await cancelPlan(r.code), nav('/party', { replace: true })))}>
            Cancel it
          </button>
          <button className="btn" onClick={() => setCancel(false)}>
            Keep it
          </button>
        </p>
      )}
      {err && <p className="party__err">{err}</p>}
      <p className="party__hint">It starts by itself at that time, once {r.yours ? 'you are' : `${r.host} is`} here. Come a few minutes early to say hi.</p>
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
        To start or plan one, open a movie or episode and press <IParty />.
      </p>
    </div>
  );
}

function Mine({ r }: { r: PartySummary }) {
  const nav = useNavigate();
  const item = useItem(r.item).data;
  return (
    <button className="party__mine" onClick={() => nav(`/party/${r.code}`)}>
      <span>
        <b>{titleOf(item) || 'Watch party'}</b>
        <small>{r.startsAt ? `${whenLabel(r.startsAt)}, ${r.going.length} coming` : `with ${names(r.names)}`}</small>
      </span>
      <span className="btn btn--grad">{r.startsAt ? 'Open' : 'Rejoin'}</span>
    </button>
  );
}

/** In the party without the video: chat, reactions and play/pause for whatever screen the movie is on. */
function Companion() {
  const party = useParty();
  const nav = useNavigate();
  const item = useItem(party.state.item).data;
  useSeconds(true);
  const s = party.state;
  const total = (item?.RunTimeTicks ?? 0) / TICKS_PER_SEC;
  const at = Math.min(total || Infinity, positionAt(s, clock.now()));
  const paused = s.phase === 'paused';
  return (
    <div className="page party party--companion">
      <div className="party__now">
        <button className="iconbtn iconbtn--lg" disabled={!(paused ? mayStart(party) : mayControl(party)) || party.status !== 'on'} onClick={() => control(paused ? { t: 'play' } : { t: 'pause', pos: at })} aria-label={paused ? 'Play for everyone' : 'Pause for everyone'}>
          {paused ? <IPlay /> : <IPause />}
        </button>
        <span className="party__title">
          <b>{titleOf(item)}</b>
          {party.info.startsAt && <small>{party.info.startsAt > clock.now() ? `Starts in ${timeLeft(party.info.startsAt - clock.now())}` : 'Starting soon'}</small>}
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
