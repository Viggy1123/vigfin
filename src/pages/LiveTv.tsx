import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type Hls from 'hls.js';
import { channelLogo, chNum, closeChannel, live, openChannel, programSub, type LivePlan, type Program } from '../api/livetv';
import { IBack, IChevDown, IChevUp, IFull, IPause, IPlay } from '../components/Icons';
import { Spinner } from '../components/Status';

// Full-screen live channel player: channel up/down (buttons, arrow keys, swipe), now/next info, back to the guide.

const fmtTime = (d: string) => new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const ms = (s: string) => new Date(s).getTime();

export default function LiveTv() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const video = useRef<HTMLVideoElement>(null);
  const hls = useRef<Hls | null>(null);
  const plan = useRef<LivePlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [slow, setSlow] = useState(0); // seconds spent starting the channel, shown after a few seconds
  const [paused, setPaused] = useState(false);
  const [ui, setUi] = useState(true);
  const [flash, setFlash] = useState('');
  const [now, setNow] = useState(Date.now);
  const hideT = useRef<number | undefined>(undefined);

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

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(t);
  }, []);

  const poke = useCallback(() => {
    setUi(true);
    window.clearTimeout(hideT.current);
    hideT.current = window.setTimeout(() => !video.current?.paused && setUi(false), 3500);
  }, []);

  useEffect(() => {
    if (!loading) return setSlow(0);
    const t0 = Date.now();
    const t = window.setInterval(() => setSlow(Math.round((Date.now() - t0) / 1000)), 1000);
    return () => window.clearInterval(t);
  }, [loading, id]);

  // open the channel's stream (and close it when leaving or switching channels)
  useEffect(() => {
    const v = video.current;
    if (!v || !id) return;
    let dead = false;
    setLoading(true);
    setError('');
    poke();
    (async () => {
      try {
        const p = await openChannel(id);
        if (dead) return closeChannel(p);
        plan.current = p;
        if (!v.canPlayType('application/vnd.apple.mpegurl')) {
          const { default: HlsCtor } = await import('hls.js/dist/hls.light.mjs');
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
          let retries = 0;
          h.on(HlsCtor.Events.ERROR, (_e, data) => {
            if (!data.fatal) return;
            // the first segments can take a few seconds while the channel spins up
            if (data.type === HlsCtor.ErrorTypes.NETWORK_ERROR && retries++ < 8) window.setTimeout(() => h.startLoad(), 1500);
            else if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR) h.recoverMediaError();
            else setError('This channel stopped playing.');
          });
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
    return () => {
      dead = true;
      const p = plan.current;
      plan.current = null;
      hls.current?.destroy();
      hls.current = null;
      v.removeAttribute('src');
      v.load();
      if (p) closeChannel(p);
    };
  }, [id, poke]);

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
      poke();
      // arrows follow the guide list (down = next channel); remote Channel +/- keep TV numbering
      if (e.key === 'ArrowDown' || e.key === 'PageUp' || e.key === 'ChannelUp') (e.preventDefault(), zap(1));
      else if (e.key === 'ArrowUp' || e.key === 'PageDown' || e.key === 'ChannelDown') (e.preventDefault(), zap(-1));
      else if (e.key === ' ' || e.key === 'k') (e.preventDefault(), toggle());
      else if (e.key === 'f') full();
      else if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'g') nav('/guide');
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [zap, nav, poke]);

  // swipe up/down on phones changes channel
  const touchY = useRef<number | null>(null);
  const pct = cur ? Math.min(1, (now - ms(cur.StartDate)) / (ms(cur.EndDate) - ms(cur.StartDate))) : 0;
  const logo = ch && channelLogo(ch, 52);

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
        onPlaying={() => (setLoading(false), setPaused(false))}
        onWaiting={() => setLoading(true)}
        onPause={() => setPaused(true)}
        onPlay={() => setPaused(false)}
        onDoubleClick={full}
      />
      {loading && !error && <Spinner full />}
      {loading && !error && slow >= 6 && (
        <p className="lplayer__starting">{slow < 40 ? `Tuning in… ${slow}s` : 'Still starting. The server may be busy, try another channel or come back.'}</p>
      )}
      {error && (
        <div className="lplayer__msg">
          <p>{error}</p>
        </div>
      )}
      {flash && <div className="lplayer__flash">{flash}</div>}

      <div className="lplayer__ui">
        <div className="lplayer__top">
          <button className="iconbtn iconbtn--lg" onClick={() => nav('/guide')} aria-label="Back to guide">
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
            {next && (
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
