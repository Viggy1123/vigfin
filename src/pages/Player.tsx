import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type Hls from 'hls.js';
import { api, episodeLabel, JF, TICKS_PER_SEC, type Item, type MediaStream, type UserData } from '../api/jellyfin';
import { getPlayback, reportProgress, reportStart, reportStopped, stopEncoding, type PlaybackPlan } from '../api/playback';
import { IAirPlay, IBack, IBookmark, ICC, IFull, IFwd, IGear, IHeart, IPause, IPip, IPlay, IRedo, IRew, IStar, IUndo, IVol, IAudio } from '../components/Icons';
import { Spinner } from '../components/Status';
import { appConfig } from '../lib/config';

type WebkitVideo = HTMLVideoElement & {
  webkitShowPlaybackTargetPicker?: () => void;
  webkitCurrentPlaybackTargetIsWireless?: boolean;
  webkitEnterFullscreen?: () => void;
  webkitSupportsPresentationMode?: (m: string) => boolean;
  webkitSetPresentationMode?: (m: string) => void;
};

type Menu = null | 'settings' | 'subs' | 'audio' | 'speed' | 'quality' | 'aspect' | 'repeat' | 'info';
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const QUALITIES: { label: string; bps?: number }[] = [
  { label: 'Auto' },
  { label: '40 Mbps', bps: 40_000_000 },
  { label: '20 Mbps', bps: 20_000_000 },
  { label: '10 Mbps', bps: 10_000_000 },
  { label: '6 Mbps', bps: 6_000_000 },
  { label: '3 Mbps', bps: 3_000_000 },
  { label: '1.5 Mbps', bps: 1_500_000 },
];
const ASPECTS = { contain: 'Auto', cover: 'Cover', fill: 'Stretch' } as const;

function fmt(t: number) {
  if (!isFinite(t) || t < 0) t = 0;
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = Math.floor(t % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

export default function Player() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const startTicks = Number(params.get('t') ?? 0);
  const nav = useNavigate();
  const qc = useQueryClient();
  const video = useRef<WebkitVideo>(null);
  const hls = useRef<Hls | null>(null);
  const plan = useRef<PlaybackPlan | null>(null);
  const wireless = useRef(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [paused, setPaused] = useState(true);
  const [time, setTime] = useState(0);
  const [dur, setDur] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [ui, setUi] = useState(true);
  const [menu, setMenu] = useState<Menu>(null);
  const [audioIdx, setAudioIdx] = useState<number>();
  const [subIdx, setSubIdx] = useState<number>(-1);
  const [streams, setStreams] = useState<MediaStream[]>([]);
  const [volume, setVolume] = useState(() => Number(localStorage.getItem('vigfin.volume') ?? 1));
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [aspect, setAspect] = useState<keyof typeof ASPECTS>('contain');
  const [repeat, setRepeat] = useState(false);
  const [quality, setQuality] = useState<number | undefined>(() => Number(localStorage.getItem('vigfin.quality')) || undefined);
  const [airplayAvail, setAirplayAvail] = useState(false);
  const [airplayOn, setAirplayOn] = useState(false);
  const [method, setMethod] = useState('');
  const hideTimer = useRef<number | undefined>(undefined);

  const item = useQuery({ queryKey: ['item', id], queryFn: () => api.item(id) });
  const it = item.data;
  const next = useQuery({
    queryKey: ['nextup', 'after', id],
    queryFn: () => api.nextUpFor(it!.SeriesId!),
    enabled: it?.Type === 'Episode' && !!it.SeriesId && dur > 0 && time > dur - 60,
  });

  // keep latest values for event handlers without re-binding
  const live = useRef({ audioIdx, subIdx, quality });
  live.current = { audioIdx, subIdx, quality };

  const report = useCallback(
    (extra: Partial<{ IsPaused: boolean }> = {}) => {
      const p = plan.current;
      const v = video.current;
      if (!p || !v) return null;
      return {
        ItemId: id,
        MediaSourceId: p.source.Id,
        PlaySessionId: p.playSessionId,
        PositionTicks: Math.round((v.currentTime + p.offsetSeconds) * TICKS_PER_SEC),
        IsPaused: v.paused,
        PlayMethod: p.playMethod,
        AudioStreamIndex: live.current.audioIdx,
        SubtitleStreamIndex: live.current.subIdx,
        ...extra,
      };
    },
    [id],
  );

  /** (Re)load the stream: first load, track/quality changes, or AirPlay hand-off. */
  const load = useCallback(
    async (opts: { startTicks: number; audioIndex?: number; subtitleIndex?: number; maxBitrate?: number; autoplay?: boolean }) => {
      const v = video.current;
      if (!v) return;
      setReady(false);
      setError('');
      const prev = plan.current;
      const airplay = wireless.current;
      try {
        const origin = airplay ? (await appConfig()).lanOrigin : undefined;
        const p = await getPlayback(id, {
          startTicks: opts.startTicks,
          audioIndex: opts.audioIndex,
          subtitleIndex: opts.subtitleIndex === -1 ? undefined : opts.subtitleIndex,
          maxBitrate: opts.maxBitrate,
          airplay,
          origin,
        });
        if (prev && prev.playMethod === 'Transcode') stopEncoding(prev.playSessionId);
        plan.current = p;
        setMethod(p.playMethod);
        setStreams(p.source.MediaStreams ?? []);
        if (opts.audioIndex === undefined) setAudioIdx(p.source.DefaultAudioStreamIndex);
        hls.current?.destroy();
        hls.current = null;
        v.querySelectorAll('track').forEach((t) => t.remove());
        const startAt = opts.startTicks / TICKS_PER_SEC;
        // Safari (Mac, iPhone, iPad) plays HLS natively, which is also what makes AirPlay work.
        if (p.isHls && !v.canPlayType('application/vnd.apple.mpegurl')) {
          const { default: HlsCtor } = await import('hls.js/dist/hls.light.mjs');
          const h = new HlsCtor({ startPosition: startAt, maxBufferLength: 30, backBufferLength: 30, enableWorker: true });
          h.on(HlsCtor.Events.ERROR, (_e, data) => {
            if (data.fatal) {
              if (data.type === HlsCtor.ErrorTypes.NETWORK_ERROR) h.startLoad();
              else if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR) h.recoverMediaError();
              else setError('Playback failed');
            }
          });
          h.loadSource(p.url);
          h.attachMedia(v);
          hls.current = h;
        } else {
          v.src = p.url;
          v.addEventListener('loadedmetadata', () => (v.currentTime = startAt), { once: true });
        }
        if (!airplay) {
          for (const s of p.source.MediaStreams ?? []) {
            if (s.Type === 'Subtitle' && s.DeliveryMethod === 'External' && s.DeliveryUrl) {
              const t = document.createElement('track');
              t.kind = 'subtitles';
              t.label = s.DisplayTitle ?? s.Language ?? `Track ${s.Index}`;
              t.srclang = s.Language ?? 'und';
              t.src = s.DeliveryUrl.startsWith('http') ? s.DeliveryUrl : `${JF}${s.DeliveryUrl}`;
              t.dataset.index = String(s.Index);
              v.appendChild(t);
            }
          }
        }
        if (opts.autoplay !== false) v.play().catch(() => setPaused(true));
        setReady(true);
        reportStart({ ...report()!, PositionTicks: opts.startTicks });
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Playback failed');
      }
    },
    [id, report],
  );

  const reloadHere = useCallback(
    (o: { audioIndex?: number; subtitleIndex?: number; maxBitrate?: number } = {}) => {
      const v = video.current!;
      load({
        startTicks: Math.round(v.currentTime * TICKS_PER_SEC),
        audioIndex: o.audioIndex ?? live.current.audioIdx,
        subtitleIndex: o.subtitleIndex ?? live.current.subIdx,
        maxBitrate: 'maxBitrate' in o ? o.maxBitrate : live.current.quality,
        autoplay: !v.paused,
      });
    },
    [load],
  );

  // initial load + cleanup
  useEffect(() => {
    const v = video.current;
    if (v) {
      v.setAttribute('x-webkit-airplay', 'allow');
      v.volume = volume;
    }
    load({ startTicks, maxBitrate: quality });
    return () => {
      const r = report();
      if (r) reportStopped(r);
      const p = plan.current;
      if (p?.playMethod === 'Transcode') stopEncoding(p.playSessionId);
      hls.current?.destroy();
      if (v) {
        v.removeAttribute('src');
        v.load();
      }
      qc.invalidateQueries({ queryKey: ['resume'] });
      qc.invalidateQueries({ queryKey: ['nextup'] });
      qc.invalidateQueries({ queryKey: ['item', id] });
      qc.invalidateQueries({ queryKey: ['episodes'] });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // AirPlay (Safari only). When the target becomes an Apple TV, re-issue the stream with an Apple TV
  // friendly profile and an absolute LAN URL, because the Apple TV fetches the video itself.
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const onAvail = (e: Event) => setAirplayAvail((e as Event & { availability?: string }).availability === 'available');
    const onWireless = () => {
      const on = !!v.webkitCurrentPlaybackTargetIsWireless;
      if (on === wireless.current) return;
      wireless.current = on;
      setAirplayOn(on);
      reloadHere();
    };
    v.addEventListener('webkitplaybacktargetavailabilitychanged', onAvail);
    v.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', onWireless);
    return () => {
      v.removeEventListener('webkitplaybacktargetavailabilitychanged', onAvail);
      v.removeEventListener('webkitcurrentplaybacktargetiswirelesschanged', onWireless);
    };
  }, [reloadHere]);

  // progress reporting every 10 s
  useEffect(() => {
    const t = window.setInterval(() => {
      const r = report();
      if (r && ready) reportProgress(r);
    }, 10_000);
    return () => window.clearInterval(t);
  }, [report, ready]);

  // text subtitles are switched client side
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    for (const t of Array.from(v.textTracks)) t.mode = 'disabled';
    const el = Array.from(v.querySelectorAll('track')).find((t) => t.dataset.index === String(subIdx));
    if (el) el.track.mode = 'showing';
  }, [subIdx, ready]);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    v.volume = volume;
    v.muted = muted;
    localStorage.setItem('vigfin.volume', String(volume));
  }, [volume, muted]);
  useEffect(() => {
    if (video.current) video.current.playbackRate = speed;
  }, [speed, ready]);
  useEffect(() => {
    if (video.current) video.current.loop = repeat;
  }, [repeat]);

  const poke = useCallback(() => {
    setUi(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      if (!video.current?.paused) {
        setUi(false);
        setMenu(null);
      }
    }, 3000);
  }, []);

  const toggle = useCallback(() => {
    const v = video.current;
    if (!v) return;
    if (v.paused) v.play();
    else v.pause();
    poke();
  }, [poke]);

  const seekTo = useCallback(
    (t: number) => {
      const v = video.current;
      if (!v) return;
      v.currentTime = Math.max(0, Math.min(v.duration || Infinity, t));
      setTime(v.currentTime);
      poke();
    },
    [poke],
  );
  const seek = useCallback((d: number) => seekTo((video.current?.currentTime ?? 0) + d), [seekTo]);

  const chapters = (it?.Chapters ?? []).map((c) => c.StartPositionTicks / TICKS_PER_SEC).filter((t) => t > 1);
  const chapterJump = (dir: 1 | -1) => {
    const t = video.current?.currentTime ?? 0;
    const all = [0, ...chapters];
    if (dir === 1) {
      const n = all.find((c) => c > t + 1);
      if (n !== undefined) seekTo(n);
      else seek(30);
    } else {
      const prev = [...all].reverse().find((c) => c < t - 3);
      seekTo(prev ?? 0);
    }
  };

  const fullscreen = useCallback(() => {
    const root = document.querySelector('[data-player-root]') as HTMLElement;
    const v = video.current;
    if (document.fullscreenElement) document.exitFullscreen();
    else if (root.requestFullscreen) root.requestFullscreen().catch(() => {});
    else v?.webkitEnterFullscreen?.(); // iPhone
  }, []);

  const pip = () => {
    const v = video.current;
    if (!v) return;
    if (document.pictureInPictureElement) document.exitPictureInPicture();
    else if (v.requestPictureInPicture) v.requestPictureInPicture().catch(() => {});
    else if (v.webkitSupportsPresentationMode?.('picture-in-picture')) v.webkitSetPresentationMode?.('picture-in-picture');
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (e.key === ' ' || e.key === 'k' || e.key === 'MediaPlayPause') {
        e.preventDefault();
        toggle();
      } else if (e.key === 'Enter' && tag !== 'BUTTON' && tag !== 'INPUT') toggle();
      else if (e.key === 'ArrowRight' || e.key === 'l') seek(e.key === 'l' ? 30 : 10);
      else if (e.key === 'ArrowLeft' || e.key === 'j') seek(-10);
      else if (e.key === 'ArrowUp') setVolume((v) => Math.min(1, v + 0.05));
      else if (e.key === 'ArrowDown') setVolume((v) => Math.max(0, v - 0.05));
      else if (e.key === 'm') setMuted((m) => !m);
      else if (e.key === 'f') fullscreen();
      else if (e.key === 'c') setMenu((m) => (m === 'subs' ? null : 'subs'));
      else if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'BrowserBack') {
        if (menu) setMenu(null);
        else if (!document.fullscreenElement) nav(-1);
      }
      poke();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [toggle, seek, fullscreen, nav, poke, menu]);

  // favorite / watchlist from the player
  const setUserData = (ud: UserData) => qc.setQueryData<Item>(['item', id], (old) => (old ? { ...old, UserData: { ...old.UserData, ...ud } } : old));
  const toggleFav = () => it && api.setFavorite(id, !it.UserData?.IsFavorite).then(setUserData);
  const toggleWatch = () => it && api.setLiked(id, !it.UserData?.Likes).then(setUserData);

  const chooseAudio = (idx: number) => {
    setMenu(null);
    if (idx === audioIdx) return;
    setAudioIdx(idx);
    reloadHere({ audioIndex: idx });
  };
  const chooseSub = (idx: number) => {
    setMenu(null);
    const s = streams.find((x) => x.Index === idx);
    const wasServer = streams.find((x) => x.Index === subIdx)?.DeliveryMethod !== 'External' && subIdx !== -1;
    setSubIdx(idx);
    // image subs (PGS etc) and AirPlay need the server; text subs switch instantly in the browser
    if ((s && s.DeliveryMethod !== 'External') || wasServer || wireless.current) reloadHere({ subtitleIndex: idx });
  };
  const chooseQuality = (bps?: number) => {
    setMenu(null);
    setQuality(bps);
    if (bps) localStorage.setItem('vigfin.quality', String(bps));
    else localStorage.removeItem('vigfin.quality');
    reloadHere({ maxBitrate: bps });
  };

  const audios = streams.filter((s) => s.Type === 'Audio');
  const subs = streams.filter((s) => s.Type === 'Subtitle');
  const vstream = streams.find((s) => s.Type === 'Video');
  const nextEp = next.data?.Items[0];
  const showNext = nextEp && nextEp.Id !== id && dur > 0 && time > dur - 45;
  const totalDur = dur || (it?.RunTimeTicks ?? 0) / TICKS_PER_SEC;
  const ends = totalDur ? new Date(Date.now() + ((totalDur - time) / speed) * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  const title = it ? (it.Type === 'Episode' ? `${it.SeriesName} · ${episodeLabel(it)} · ${it.Name}` : `${it.Name}${it.ProductionYear ? ` (${it.ProductionYear})` : ''}`) : '';
  const qualityLabel = QUALITIES.find((q) => q.bps === quality)?.label ?? 'Auto';
  const volLevel = muted ? 0 : volume;

  const Opt = ({ on, onClick, children }: { on?: boolean; onClick: () => void; children: React.ReactNode }) => (
    <button className={`pm__opt ${on ? 'on' : ''}`} onClick={onClick}>
      {children}
    </button>
  );

  return (
    <div className={`player ${ui || paused || menu ? 'player--ui' : ''}`} data-player-root onMouseMove={poke} onTouchStart={poke}>
      <video
        ref={video}
        className="player__video"
        style={{ objectFit: aspect }}
        playsInline
        preload="auto"
        crossOrigin="anonymous"
        onClick={() => (menu ? setMenu(null) : toggle())}
        onDoubleClick={fullscreen}
        onPlay={() => {
          setPaused(false);
          poke();
          const r = report({ IsPaused: false });
          if (r) reportProgress(r);
        }}
        onPause={() => {
          setPaused(true);
          setUi(true);
          const r = report({ IsPaused: true });
          if (r) reportProgress(r);
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          setTime(v.currentTime);
          if (v.buffered.length) setBuffered(v.buffered.end(v.buffered.length - 1));
        }}
        onDurationChange={(e) => isFinite(e.currentTarget.duration) && setDur(e.currentTarget.duration)}
        onEnded={() => {
          if (repeat) return;
          if (nextEp && nextEp.Id !== id) nav(`/play/${nextEp.Id}`, { replace: true });
          else nav(-1);
        }}
        onError={() => !hls.current && setError('This file could not be played here.')}
      />
      {!ready && !error && <Spinner full />}
      {airplayOn && (
        <div className="player__airplay">
          <IAirPlay />
          <p>Playing on Apple TV</p>
        </div>
      )}
      {error && (
        <div className="player__error">
          <p>{error}</p>
          <button className="btn" onClick={() => reloadHere()}>
            Retry
          </button>
        </div>
      )}

      <div className="player__top">
        <button className="pbtn" onClick={() => nav(-1)} aria-label="Back">
          <IBack />
        </button>
        <div className="player__title">{title}</div>
        <div className="controls__spacer" />
        {airplayAvail && (
          <button className={`pbtn ${airplayOn ? 'pbtn--on' : ''}`} onClick={() => video.current?.webkitShowPlaybackTargetPicker?.()} aria-label="AirPlay" title="AirPlay">
            <IAirPlay />
          </button>
        )}
      </div>

      {showNext && (
        <button className="btn btn--grad player__next" onClick={() => nav(`/play/${nextEp.Id}`, { replace: true })}>
          Next: {episodeLabel(nextEp)} {nextEp.Name}
        </button>
      )}

      <div className="player__bottom">
        <div className="seek">
          <span>{fmt(time)}</span>
          <div className="seek__bar">
            <div className="seek__track">
              <div className="seek__buf" style={{ transform: `scaleX(${totalDur ? Math.min(1, buffered / totalDur) : 0})` }} />
              <div className="seek__fill" style={{ transform: `scaleX(${totalDur ? time / totalDur : 0})` }} />
            </div>
            {totalDur > 0 &&
              chapters.map((c) => <span key={c} className="seek__chapter" style={{ left: `${(c / totalDur) * 100}%` }} />)}
            <span className="seek__thumb" style={{ left: `${totalDur ? (time / totalDur) * 100 : 0}%` }} />
            <input
              type="range"
              min={0}
              max={totalDur || 0}
              step={1}
              value={time}
              aria-label="Seek"
              onChange={(e) => seekTo(Number(e.target.value))}
            />
          </div>
          <span>-{fmt(totalDur - time)}</span>
        </div>
        <div className="controls">
          <button className="pbtn" onClick={() => chapterJump(-1)} aria-label="Previous chapter" title="Previous chapter">
            <IUndo />
          </button>
          <button className="pbtn" onClick={() => seek(-10)} aria-label="Back 10 seconds" title="Back 10s">
            <IRew />
          </button>
          <button className="pbtn pbtn--play" onClick={toggle} aria-label={paused ? 'Play' : 'Pause'}>
            {paused ? <IPlay /> : <IPause />}
          </button>
          <button className="pbtn" onClick={() => seek(30)} aria-label="Forward 30 seconds" title="Forward 30s">
            <IFwd />
          </button>
          <button className="pbtn" onClick={() => chapterJump(1)} aria-label="Next chapter" title="Next chapter">
            <IRedo />
          </button>
          {it?.CommunityRating ? (
            <span className="controls__rating">
              <IStar /> {it.CommunityRating.toFixed(1)}
            </span>
          ) : null}
          {ends && <span className="controls__ends">Ends at {ends}</span>}
          <div className="controls__spacer" />
          <button className="pbtn" onClick={toggleFav} aria-label="Favorite" title="Favorite">
            <IHeart on={it?.UserData?.IsFavorite} />
          </button>
          {subs.length > 0 && (
            <button className={`pbtn ${subIdx !== -1 ? 'pbtn--on' : ''}`} onClick={() => setMenu(menu === 'subs' ? null : 'subs')} aria-label="Subtitles" title="Subtitles">
              <ICC />
            </button>
          )}
          {audios.length > 1 && (
            <button className="pbtn" onClick={() => setMenu(menu === 'audio' ? null : 'audio')} aria-label="Audio track" title="Audio track">
              <IAudio />
            </button>
          )}
          <div className="volume">
            <button className="pbtn" onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Unmute' : 'Mute'}>
              <IVol level={volLevel} />
            </button>
            <div className="volume__bar">
              <div className="volume__fill" style={{ transform: `scaleX(${volLevel})` }} />
              <span className="volume__thumb" style={{ left: `${volLevel * 100}%` }} />
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={volLevel}
                aria-label="Volume"
                onChange={(e) => {
                  setVolume(Number(e.target.value));
                  setMuted(false);
                }}
              />
            </div>
          </div>
          <button className="pbtn" onClick={toggleWatch} aria-label="Watchlist" title="Watchlist">
            <IBookmark on={!!it?.UserData?.Likes} />
          </button>
          <button className={`pbtn ${menu === 'settings' ? 'pbtn--on' : ''}`} onClick={() => setMenu(menu ? null : 'settings')} aria-label="Settings" title="Settings">
            <IGear />
          </button>
          {(document.pictureInPictureEnabled || video.current?.webkitSupportsPresentationMode) && (
            <button className="pbtn" onClick={pip} aria-label="Picture in picture" title="Picture in picture">
              <IPip />
            </button>
          )}
          <button className="pbtn" onClick={fullscreen} aria-label="Fullscreen" title="Fullscreen">
            <IFull />
          </button>
        </div>
      </div>

      {menu && (
        <div className="pmenu" onMouseMove={(e) => e.stopPropagation()}>
          {menu === 'settings' && (
            <>
              <button className="pm__row" onClick={() => setMenu('aspect')}>
                <span>Aspect Ratio</span>
                <span className="pm__val">{ASPECTS[aspect]}</span>
              </button>
              <button className="pm__row" onClick={() => setMenu('speed')}>
                <span>Playback Speed</span>
                <span className="pm__val">{speed}x</span>
              </button>
              <button className="pm__row" onClick={() => setMenu('quality')}>
                <span>Quality</span>
                <span className="pm__val">{qualityLabel}</span>
              </button>
              <button className="pm__row" onClick={() => setMenu('repeat')}>
                <span>Repeat Mode</span>
                <span className="pm__val">{repeat ? 'Repeat one' : 'None'}</span>
              </button>
              <button className="pm__row" onClick={() => setMenu('info')}>
                <span>Playback Info</span>
              </button>
            </>
          )}
          {menu !== 'settings' && menu !== 'subs' && menu !== 'audio' && (
            <button className="pm__back" onClick={() => setMenu('settings')}>
              <IBack /> Back
            </button>
          )}
          {menu === 'aspect' &&
            (Object.keys(ASPECTS) as (keyof typeof ASPECTS)[]).map((a) => (
              <Opt key={a} on={aspect === a} onClick={() => (setAspect(a), setMenu(null))}>
                {ASPECTS[a]}
              </Opt>
            ))}
          {menu === 'speed' &&
            SPEEDS.map((s) => (
              <Opt key={s} on={speed === s} onClick={() => (setSpeed(s), setMenu(null))}>
                {s}x
              </Opt>
            ))}
          {menu === 'quality' &&
            QUALITIES.map((q) => (
              <Opt key={q.label} on={quality === q.bps} onClick={() => chooseQuality(q.bps)}>
                {q.label}
              </Opt>
            ))}
          {menu === 'repeat' && (
            <>
              <Opt on={!repeat} onClick={() => (setRepeat(false), setMenu(null))}>
                None
              </Opt>
              <Opt on={repeat} onClick={() => (setRepeat(true), setMenu(null))}>
                Repeat one
              </Opt>
            </>
          )}
          {menu === 'info' && (
            <div className="pm__info">
              <div><span>Play method</span><b>{method === 'DirectPlay' ? 'Direct play' : method === 'DirectStream' ? 'Direct stream (remux)' : 'Transcode'}</b></div>
              <div><span>Container</span><b>{plan.current?.source.Container ?? ''}</b></div>
              {vstream && <div><span>Video</span><b>{vstream.DisplayTitle}</b></div>}
              <div><span>Audio</span><b>{audios.find((a) => a.Index === audioIdx)?.DisplayTitle ?? ''}</b></div>
              {plan.current?.source.Bitrate ? <div><span>Bitrate</span><b>{(plan.current.source.Bitrate / 1e6).toFixed(1)} Mbps</b></div> : null}
              <div><span>Output</span><b>{video.current ? `${video.current.videoWidth}x${video.current.videoHeight}` : ''}</b></div>
              {airplayOn && <div><span>AirPlay</span><b>On</b></div>}
            </div>
          )}
          {menu === 'subs' && (
            <>
              <h3>Subtitles</h3>
              <Opt on={subIdx === -1} onClick={() => chooseSub(-1)}>
                Off
              </Opt>
              {subs.map((s) => (
                <Opt key={s.Index} on={subIdx === s.Index} onClick={() => chooseSub(s.Index)}>
                  {s.DisplayTitle ?? s.Language ?? `Track ${s.Index}`}
                </Opt>
              ))}
            </>
          )}
          {menu === 'audio' && (
            <>
              <h3>Audio</h3>
              {audios.map((s) => (
                <Opt key={s.Index} on={audioIdx === s.Index} onClick={() => chooseAudio(s.Index)}>
                  {s.DisplayTitle ?? s.Language ?? `Track ${s.Index}`}
                </Opt>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
