import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type Hls from 'hls.js';
import { channelLogo, chNum, closeChannel, live, openChannel, programBackdrop, programImage, programSub, type LivePlan, type Program } from '../api/livetv';
import { useBack } from '../lib/back';
import { playsHlsItself, recoverHls } from '../lib/hlsErrors';
import { IBack, IChevDown, IChevUp, IClose, IFull, IPause, IPlay } from '../components/Icons';
import { Spinner } from '../components/Status';

// Full-screen live channel player: channel up/down (buttons, arrow keys, swipe), now/next info, back to the guide.

const fmtTime = (d: string) => new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const ms = (s: string) => new Date(s).getTime();
const clock = (t: number) => {
  const s = Math.max(0, Math.ceil(t / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const SOON = 120_000; // the "up next" card shows in the last 2 minutes of a program

export default function LiveTv() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const leave = useBack('/guide');
  const video = useRef<HTMLVideoElement>(null);
  const hls = useRef<Hls | null>(null);
  const plan = useRef<LivePlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [take, setTake] = useState(0); // goes up to tune in again
  // tune-in progress: each step (opening the channel, playlist ready, video buffered) raises the floor;
  // between steps the bar keeps creeping toward the next step so it never looks frozen
  const [tuning, setTuning] = useState(true);
  const [prog, setProg] = useState(0);
  const step = useRef({ floor: 0, ceil: 0.3, t0: Date.now() });
  const [slow, setSlow] = useState(false);
  const [paused, setPaused] = useState(false);
  const [ui, setUi] = useState(true);
  const [flash, setFlash] = useState('');
  const [now, setNow] = useState(Date.now);
  const hideT = useRef<number | undefined>(undefined);
  const [intro, setIntro] = useState(''); // channel id whose ident is showing
  const introFor = useRef('');
  const [skipped, setSkipped] = useState(''); // "up next" card the viewer closed

  const channels = useQuery({ queryKey: ['live', 'channels'], queryFn: live.channels, staleTime: 60_000 });
  const list = channels.data ?? [];
  const idx = list.findIndex((c) => c.Id === id);
  const ch = idx >= 0 ? list[idx] : undefined;
  const progs = useQuery({
    queryKey: ['live', 'nownext', id],
    queryFn: () => live.programs([id], new Date(), new Date(Date.now() + 6 * 3_600_000)).then((ps) => ps.filter((p) => p.ChannelId === id)),
    refetchInterval: 60_000,
  });
  const cur: Program | undefined = progs.data?.find((p) => ms(p.StartDate) <= now && ms(p.EndDate) > now);
  const next: Program | undefined = progs.data?.find((p) => ms(p.StartDate) >= (cur ? ms(cur.EndDate) : now));

  const left = cur ? ms(cur.EndDate) - now : Infinity;
  const soon = !!next && left <= SOON;
  const near = left <= SOON + 15_000;
  // tick every second while the "up next" countdown is (nearly) on screen, otherwise every 15s
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), near ? 1000 : 15_000);
    return () => window.clearInterval(t);
  }, [near]);

  // channel ident: once per tune-in, when the picture first appears, like a network bumper
  useEffect(() => {
    if (!intro) return;
    const t = window.setTimeout(() => setIntro(''), 3600);
    return () => window.clearTimeout(t);
  }, [intro]);

  const poke = useCallback(() => {
    setUi(true);
    window.clearTimeout(hideT.current);
    hideT.current = window.setTimeout(() => !video.current?.paused && setUi(false), 3500);
  }, []);

  useEffect(() => {
    if (!tuning) return;
    const t0 = Date.now();
    const t = window.setInterval(() => {
      const { floor, ceil, t0: s0 } = step.current;
      setProg(floor + (ceil - floor) * (1 - Math.exp(-(Date.now() - s0) / 3000)));
      setSlow(Date.now() - t0 > 40_000);
    }, 100);
    return () => window.clearInterval(t);
  }, [tuning]);
  const reach = (floor: number, ceil: number) => {
    if (floor > step.current.floor) step.current = { floor, ceil, t0: Date.now() };
  };

  // open the channel's stream (and close it when leaving or switching channels)
  useEffect(() => {
    const v = video.current;
    if (!v || !id) return;
    let dead = false;
    setLoading(true);
    setError('');
    setTuning(true);
    setProg(0);
    setSlow(false);
    setIntro('');
    introFor.current = '';
    step.current = { floor: 0, ceil: 0.3, t0: Date.now() };
    poke();
    (async () => {
      try {
        const p = await openChannel(id);
        if (dead) return closeChannel(p, id);
        plan.current = p;
        reach(0.3, 0.6);
        if (!playsHlsItself(v)) {
          const { default: HlsCtor } = await import('hls.js/dist/hls.light.mjs');
          if (dead) return;
          const h = new HlsCtor({
            // Sit ~8s (4 x 2s segments) behind live so there is always video in hand. ErsatzTV works ahead
            // faster than real time when a channel starts, so this costs little extra tune-in time.
            liveSyncDurationCount: 4,
            // never jump forward to "catch up" after a hiccup; that would throw the cushion away
            liveMaxLatencyDurationCount: Infinity,
            maxLiveSyncPlaybackRate: 1,
            maxBufferLength: 60,
            backBufferLength: 30,
            enableWorker: true,
            startFragPrefetch: true,
          });
          h.on(HlsCtor.Events.MANIFEST_PARSED, () => reach(0.6, 0.75));
          h.on(HlsCtor.Events.FRAG_BUFFERED, () => {
            const b = v.buffered.length ? v.buffered.end(v.buffered.length - 1) - v.currentTime : 0;
            reach(0.75 + 0.2 * Math.min(1, b / 8), 0.98);
          });
          recoverHls(h, HlsCtor, p.url, () => !dead && setError('This channel stopped playing.'));
          h.loadSource(p.url);
          h.attachMedia(v);
          hls.current = h;
        } else {
          v.src = p.url;
        }
        // Live TV is never reported as playback, so nothing watched here is marked played or shows up in Continue Watching.
        v.play().catch(() => setPaused(true));
      } catch (e) {
        if (!dead) setError(e instanceof Error ? e.message : 'Could not tune to this channel');
      }
    })();
    // closing or reloading the tab skips React cleanup, which left channels encoding on the server
    const onHide = () => {
      const p = plan.current;
      plan.current = null;
      if (p) closeChannel(p, id);
    };
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      dead = true;
      const p = plan.current;
      plan.current = null;
      hls.current?.destroy();
      hls.current = null;
      v.removeAttribute('src');
      v.load();
      if (p) closeChannel(p, id);
    };
  }, [id, poke, take]);

  const zap = useCallback(
    (dir: number) => {
      if (!list.length) return;
      const n = list[(Math.max(idx, 0) + dir + list.length) % list.length];
      setFlash(`${chNum(n)} ${n.Name}`);
      window.setTimeout(() => setFlash(''), 1500);
      nav(`/live/${n.Id}`, { replace: true });
    },
    [list, idx, nav],
  );

  const toggle = () => {
    const v = video.current;
    if (!v) return;
    if (v.paused) v.play();
    else v.pause();
  };
  const full = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      poke();
      // arrows follow the guide list (down = next channel); remote Channel +/- keep TV numbering
      if (e.key === 'ArrowDown' || e.key === 'PageUp' || e.key === 'ChannelUp') (e.preventDefault(), zap(1));
      else if (e.key === 'ArrowUp' || e.key === 'PageDown' || e.key === 'ChannelDown') (e.preventDefault(), zap(-1));
      else if (e.key === ' ' || e.key === 'k') (e.preventDefault(), toggle());
      else if (e.key === 'f') full();
      else if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'g') leave();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [zap, leave, poke]);

  // swipe up/down on phones changes channel
  const touchY = useRef<number | null>(null);
  const pct = cur ? Math.min(1, (now - ms(cur.StartDate)) / (ms(cur.EndDate) - ms(cur.StartDate))) : 0;
  const logo = ch && channelLogo(ch, 52);
  const bigLogo = ch && channelLogo(ch, 160);
  const nextArt = next && programImage(next, 320);
  const showNext = soon && next && skipped !== next.Id && !tuning && !error;

  return (
    <div
      className={`lplayer ${ui || paused || loading ? 'is-ui' : ''}`}
      onMouseMove={poke}
      onClick={poke}
      onTouchStart={(e) => (touchY.current = e.touches[0].clientY)}
      onTouchEnd={(e) => {
        const y0 = touchY.current;
        touchY.current = null;
        if (y0 === null) return;
        const dy = e.changedTouches[0].clientY - y0;
        if (Math.abs(dy) > 70) zap(dy < 0 ? 1 : -1);
      }}
    >
      <video
        ref={video}
        playsInline
        autoPlay
        onPlaying={() => {
          setLoading(false);
          setPaused(false);
          setTuning(false);
          if (introFor.current !== id) (introFor.current = id), setIntro(id);
        }}
        onWaiting={() => setLoading(true)}
        onPause={() => setPaused(true)}
        onPlay={() => setPaused(false)}
        onDoubleClick={full}
        onError={(e) => !hls.current && e.currentTarget.getAttribute('src') && setError('This channel stopped playing.')}
      />
      {loading && !error && !tuning && <Spinner full />}
      {tuning && !error && (
        <div className="lplayer__tune" role="progressbar" aria-label="Tuning in" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(prog * 100)}>
          <span>{slow ? 'Still starting. The server may be busy, try another channel or come back.' : 'Tuning in'}</span>
          <div className="lplayer__tunebar"><i style={{ transform: `scaleX(${prog})` }} /></div>
        </div>
      )}
      {error && (
        <div className="lplayer__msg">
          <p>{error}</p>
          <button className="btn" onClick={() => setTake((n) => n + 1)}>
            Try again
          </button>
        </div>
      )}
      {flash && <div className="lplayer__flash">{flash}</div>}

      {/* faint network bug in the corner while the controls are hidden */}
      {logo && !tuning && !error && <img className="lplayer__bug" src={logo} alt="" />}

      {intro === id && ch && (
        <div className="lplayer__ident" aria-live="polite" key={id}>
          {bigLogo ? <img src={bigLogo} alt="" /> : <b className="lplayer__identnum">{chNum(ch)}</b>}
          <div className="lplayer__identtxt">
            <span>
              {chNum(ch)} · {ch.Name}
            </span>
            {cur && <strong>{cur.Name}</strong>}
            {cur && <small>Until {fmtTime(cur.EndDate)}</small>}
          </div>
        </div>
      )}

      {showNext && next && (
        <div className="lplayer__upnext" role="status" key={next.Id}>
          {nextArt && (
            <span className="lplayer__upnextart">
              <img src={programBackdrop(next)} alt="" className="fit__bg" />
              <img src={nextArt} alt="" className="fit__art" />
            </span>
          )}
          <div className="lplayer__upnexttxt">
            <span className="lplayer__upnextlbl">
              Up next <em>in {clock(ms(next.StartDate) - now)}</em>
            </span>
            <strong>{next.Name}</strong>
            <small>{[programSub(next), fmtTime(next.StartDate)].filter(Boolean).join(' · ')}</small>
          </div>
          <button
            className="lplayer__upnextx"
            aria-label="Hide up next"
            onClick={(e) => (e.stopPropagation(), setSkipped(next.Id))}
          >
            <IClose />
          </button>
          <i className="lplayer__upnextbar" style={{ transform: `scaleX(${Math.max(0, Math.min(1, 1 - left / SOON))})` }} />
        </div>
      )}

      <div className="lplayer__ui">
        <div className="lplayer__top">
          <button className="iconbtn iconbtn--lg" onClick={leave} aria-label="Back to guide">
            <IBack />
          </button>
          <div className="lplayer__ch">
            {logo && <img src={logo} alt="" />}
            <span>{ch ? `${chNum(ch)} · ${ch.Name}` : ''}</span>
          </div>
        </div>
        <div className="lplayer__bottom">
          <div className="lplayer__now">
            {cur ? (
              <>
                <h1 className="lplayer__title">{cur.Name}</h1>
                <p className="lplayer__sub">
                  {[programSub(cur), `${fmtTime(cur.StartDate)} – ${fmtTime(cur.EndDate)}`].filter(Boolean).join(' · ')}
                </p>
                <div className="lplayer__track">
                  <i style={{ transform: `scaleX(${pct})` }} />
                </div>
              </>
            ) : (
              <h1 className="lplayer__title">{ch?.Name ?? 'Live TV'}</h1>
            )}
            {next && !showNext && (
              <p className="lplayer__next">
                Up next at {fmtTime(next.StartDate)}: {next.Name}
              </p>
            )}
          </div>
          <div className="lplayer__btns">
            <button className="iconbtn iconbtn--lg" onClick={() => zap(1)} aria-label="Next channel">
              <IChevDown />
            </button>
            <button className="iconbtn iconbtn--lg" onClick={() => zap(-1)} aria-label="Previous channel">
              <IChevUp />
            </button>
            <button className="iconbtn iconbtn--lg" onClick={toggle} aria-label={paused ? 'Play' : 'Pause'}>
              {paused ? <IPlay /> : <IPause />}
            </button>
            <button className="iconbtn iconbtn--lg" onClick={full} aria-label="Full screen">
              <IFull on={false} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
