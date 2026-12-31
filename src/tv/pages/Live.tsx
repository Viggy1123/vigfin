import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { channelLogo, chNum, closeChannel, live, openChannel, programBackdrop, programImage, programSub, type LivePlan } from '../../api/livetv';
import { useBack, useKeys } from '../keys';
import { keepScreenOn } from '../platform';
import { attachStream } from '../stream';
import { clock } from '../ui';

const ms = (s: string) => new Date(s).getTime();
/** Let someone run through channels before the server starts encoding one. */
const SETTLE = 500;
/** The "up next" card shows in the last 2 minutes of a program, like a cable network's next-up bumper. */
const SOON = 120_000;
const mmss = (t: number) => {
  const s = Math.max(0, Math.ceil(t / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export default function Live() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const back = useBack();
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<'tuning' | 'on' | 'wait'>('tuning');
  const [err, setErr] = useState('');
  const [ui, setUi] = useState(true);
  const [paused, setPaused] = useState(false);
  const [away, setAway] = useState(document.hidden);
  const [take, setTake] = useState(0);
  const hide = useRef(0);
  const ch = useQuery({ queryKey: ['live', 'channels'], queryFn: live.channels, staleTime: 60_000 });
  const list = ch.data ?? [];
  const at = list.findIndex((c) => c.Id === id);
  const c = list[at];
  const progs = useQuery({
    queryKey: ['live', 'nownext', id],
    queryFn: () => live.programs([id], new Date(), new Date(Date.now() + 6 * 3_600_000)).then((ps) => ps.filter((p) => p.ChannelId === id)),
    refetchInterval: 60_000,
  });
  const [now, setNow] = useState(Date.now);
  const cur = progs.data?.find((p) => ms(p.StartDate) <= now && ms(p.EndDate) > now);
  const next = progs.data?.find((p) => ms(p.StartDate) >= (cur ? ms(cur.EndDate) : now));

  const left = cur ? ms(cur.EndDate) - now : Infinity;
  const near = left <= SOON + 15_000;
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), near ? 1000 : 15_000);
    return () => window.clearInterval(t);
  }, [near]);
  const upNext = next && left <= SOON && state !== 'tuning' && !err ? next : undefined;
  const upArt = upNext && programImage(upNext, 360);

  const poke = useCallback(() => {
    setUi(true);
    window.clearTimeout(hide.current);
    hide.current = window.setTimeout(() => setUi(false), 4500);
  }, []);

  // Home button pressed or TV switched input: stop, so the server is not left encoding a channel nobody watches
  useEffect(() => {
    const f = () => setAway(document.hidden);
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);

  useEffect(() => {
    const v = video.current;
    if (!v || !id || away) return;
    let dead = false;
    let plan: LivePlan | null = null;
    let detach = () => {};
    setState('tuning');
    setErr('');
    poke();
    const t = window.setTimeout(async () => {
      try {
        const p = await openChannel(id);
        if (dead) return closeChannel(p, id);
        plan = p;
        detach = attachStream(v, {
          url: p.url,
          isHls: true,
          // stay about 8 seconds behind live, and never jump ahead, so short hiccups do not show
          config: { liveSyncDurationCount: 4, liveMaxLatencyDurationCount: Infinity, maxLiveSyncPlaybackRate: 1, maxBufferLength: 60, startPosition: -1 },
          onError: (m) => !dead && setErr(m),
        });
      } catch (e) {
        if (!dead) setErr(e instanceof Error ? e.message : 'Could not tune to this channel');
      }
    }, SETTLE);
    const bye = () => {
      if (plan) closeChannel(plan, id);
      plan = null;
    };
    addEventListener('pagehide', bye);
    return () => {
      dead = true;
      window.clearTimeout(t);
      removeEventListener('pagehide', bye);
      detach();
      bye();
    };
  }, [id, away, take, poke]);
  useEffect(() => {
    keepScreenOn(true);
    return () => {
      keepScreenOn(false);
      window.clearTimeout(hide.current);
    };
  }, []);

  const zap = (d: number) => list.length && nav(`/live/${list[(Math.max(at, 0) + d + list.length) % list.length].Id}`, { replace: true });
  useKeys((a) => {
    const v = video.current;
    if (!a) return false;
    if (a === 'back' || a === 'stop') return back(), true;
    poke();
    // Down follows the guide (next channel). Channel up on the remote means a higher number, also next.
    if (a === 'down' || a === 'chup') zap(1);
    else if (a === 'up' || a === 'chdown') zap(-1);
    else if (a === 'ok' && err) setTake((n) => n + 1);
    else if (v && (a === 'ok' || a === 'playpause' || a === 'play' || a === 'pause')) {
      if (a === 'play' || (a !== 'pause' && v.paused)) v.play().catch(() => {});
      else v.pause();
    }
    return true;
  });
  const logo = c && channelLogo(c);
  const show = ui || paused || state !== 'on' || !!err;
  return (
    <div className="player">
      <video
        ref={video}
        playsInline
        onPlaying={() => (setState('on'), setPaused(false))}
        onWaiting={() => setState((s) => (s === 'on' ? 'wait' : s))}
        onPause={() => setPaused(true)}
        onPlay={() => setPaused(false)}
      />
      {state === 'wait' && !err && <div className="spin" />}
      {upNext && (
        <div className="upnext" key={upNext.Id}>
          {upArt && (
            <span className="upnext__art">
              <img src={programBackdrop(upNext)} alt="" className="fit__bg" />
              <img src={upArt} alt="" className="fit__art" />
            </span>
          )}
          <div>
            <p className="upnext__lbl">
              Up next <span>in {mmss(ms(upNext.StartDate) - now)}</span>
            </p>
            <h2>{upNext.Name}</h2>
            <p className="meta">{[programSub(upNext), clock(ms(upNext.StartDate))].filter(Boolean).join('  ·  ')}</p>
          </div>
        </div>
      )}
      <div className={`osd ${show ? 'osd--in' : ''}`}>
        <div className="osd__bottom live">
          {logo && <img src={logo} alt="" className="live__logo" />}
          <div className="live__text">
            <p className="meta">{c && `${chNum(c)} · ${c.Name}`}</p>
            <h1>{cur?.Name ?? c?.Name}</h1>
            {cur && <p>{[programSub(cur), `${clock(ms(cur.StartDate))} to ${clock(ms(cur.EndDate))}`].filter(Boolean).join('  ·  ')}</p>}
            {cur && (
              <span className="bar bar--live">
                <span style={{ transform: `scaleX(${(now - ms(cur.StartDate)) / (ms(cur.EndDate) - ms(cur.StartDate))})` }} />
              </span>
            )}
            <p className="live__next">{err ? `${err} Press OK to try again.` : state === 'tuning' ? 'Tuning in…' : next ? `Next at ${clock(ms(next.StartDate))}: ${next.Name}` : ''}</p>
          </div>
          <p className="live__hint">▲▼ channel</p>
        </div>
      </div>
    </div>
  );
}
