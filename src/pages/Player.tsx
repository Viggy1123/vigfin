import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type Hls from 'hls.js';
import { api, episodeLabel, JF, TICKS_PER_SEC, type MediaStream } from '../api/jellyfin';
import { getPlayback, reportProgress, reportStart, reportStopped, stopEncoding, type PlaybackPlan } from '../api/playback';
import { IAudio, IBack, ICC, IFull, IPause, IPlay, ISkip } from '../components/Icons';
import { Spinner } from '../components/Status';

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
  const video = useRef<HTMLVideoElement>(null);
  const hls = useRef<Hls | null>(null);
  const plan = useRef<PlaybackPlan | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [paused, setPaused] = useState(true);
  const [time, setTime] = useState(0);
  const [dur, setDur] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [ui, setUi] = useState(true);
  const [panel, setPanel] = useState<'audio' | 'subs' | null>(null);
  const [audioIdx, setAudioIdx] = useState<number>();
  const [subIdx, setSubIdx] = useState<number>(-1);
  const [streams, setStreams] = useState<MediaStream[]>([]);
  const hideTimer = useRef<number | undefined>(undefined);

  const item = useQuery({ queryKey: ['item', id], queryFn: () => api.item(id) });
  const next = useQuery({
    queryKey: ['nextup', 'after', id],
    queryFn: () => api.nextUpFor(item.data!.SeriesId!),
    enabled: item.data?.Type === 'Episode' && !!item.data.SeriesId && dur > 0 && time > dur - 60,
  });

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
        AudioStreamIndex: audioIdx,
        SubtitleStreamIndex: subIdx,
        ...extra,
      };
    },
    [id, audioIdx, subIdx],
  );

  /** (Re)load the stream: first load, or after an audio/subtitle change that needs a new server stream. */
  const load = useCallback(
    async (opts: { startTicks: number; audioIndex?: number; subtitleIndex?: number }) => {
      const v = video.current;
      if (!v) return;
      setReady(false);
      setError('');
      const prev = plan.current;
      try {
        const p = await getPlayback(id, { startTicks: opts.startTicks, audioIndex: opts.audioIndex, subtitleIndex: opts.subtitleIndex === -1 ? undefined : opts.subtitleIndex });
        if (prev && prev.playMethod === 'Transcode') stopEncoding(prev.playSessionId);
        plan.current = p;
        setStreams(p.source.MediaStreams ?? []);
        if (opts.audioIndex === undefined) setAudioIdx(p.source.DefaultAudioStreamIndex);
        hls.current?.destroy();
        hls.current = null;
        // remove old external subtitle tracks
        v.querySelectorAll('track').forEach((t) => t.remove());
        const startAt = opts.startTicks / TICKS_PER_SEC;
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
        // external text subtitles (converted to WebVTT by Jellyfin)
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
        v.play().catch(() => setPaused(true));
        setReady(true);
        reportStart({ ...report()!, PositionTicks: opts.startTicks });
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Playback failed');
      }
    },
    [id, report],
  );

  // initial load
  useEffect(() => {
    load({ startTicks });
    const v = video.current;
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

  // progress reporting every 10 s
  useEffect(() => {
    const t = window.setInterval(() => {
      const r = report();
      if (r && ready) reportProgress(r);
    }, 10_000);
    return () => window.clearInterval(t);
  }, [report, ready]);

  // apply text subtitle selection client side
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    for (const t of Array.from(v.textTracks)) t.mode = 'disabled';
    const tracks = Array.from(v.querySelectorAll('track'));
    const el = tracks.find((t) => t.dataset.index === String(subIdx));
    if (el) el.track.mode = 'showing';
  }, [subIdx, ready]);

  // auto-hide controls
  const poke = useCallback(() => {
    setUi(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      if (!video.current?.paused) setUi(false);
    }, 2800);
  }, []);

  const toggle = useCallback(() => {
    const v = video.current;
    if (!v) return;
    if (v.paused) v.play();
    else v.pause();
    poke();
  }, [poke]);

  const seek = useCallback(
    (delta: number) => {
      const v = video.current;
      if (!v) return;
      v.currentTime = Math.max(0, Math.min(v.duration || Infinity, v.currentTime + delta));
      poke();
    },
    [poke],
  );

  const fullscreen = useCallback(() => {
    const root = document.querySelector('[data-player-root]') as HTMLElement & { webkitRequestFullscreen?: () => void };
    const v = video.current as HTMLVideoElement & { webkitEnterFullscreen?: () => void };
    if (document.fullscreenElement) document.exitFullscreen();
    else if (root.requestFullscreen) root.requestFullscreen().catch(() => {});
    else v?.webkitEnterFullscreen?.(); // iPhone
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'k' || e.key === 'Enter' || e.key === 'MediaPlayPause') {
        if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'BUTTON') return;
        e.preventDefault();
        toggle();
      } else if (e.key === 'ArrowRight' || e.key === 'l') seek(10);
      else if (e.key === 'ArrowLeft' || e.key === 'j') seek(-10);
      else if (e.key === 'f') fullscreen();
      else if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'BrowserBack') {
        if (!document.fullscreenElement) nav(-1);
      } else poke();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [toggle, seek, fullscreen, nav, poke]);

  const chooseAudio = (idx: number) => {
    setPanel(null);
    if (idx === audioIdx) return;
    setAudioIdx(idx);
    const v = video.current!;
    load({ startTicks: Math.round(v.currentTime * TICKS_PER_SEC), audioIndex: idx, subtitleIndex: subIdx });
  };
  const chooseSub = (idx: number) => {
    setPanel(null);
    const s = streams.find((x) => x.Index === idx);
    const wasBurned = streams.find((x) => x.Index === subIdx)?.DeliveryMethod === 'Encode';
    setSubIdx(idx);
    // image subs (PGS etc) need a server side burn-in, so reload; text subs switch instantly
    if ((s && s.DeliveryMethod === 'Encode') || wasBurned) {
      const v = video.current!;
      load({ startTicks: Math.round(v.currentTime * TICKS_PER_SEC), audioIndex: audioIdx, subtitleIndex: idx });
    }
  };

  const audios = streams.filter((s) => s.Type === 'Audio');
  const subs = streams.filter((s) => s.Type === 'Subtitle');
  const it = item.data;
  const nextEp = next.data?.Items[0];
  const showNext = nextEp && nextEp.Id !== id && dur > 0 && time > dur - 45;
  const totalDur = dur || (it?.RunTimeTicks ?? 0) / TICKS_PER_SEC;

  return (
    <div className={`player ${ui || paused ? 'player--ui' : ''}`} data-player-root onMouseMove={poke} onTouchStart={poke}>
      <video
        ref={video}
        className="player__video"
        playsInline
        preload="auto"
        crossOrigin="anonymous"
        onClick={toggle}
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
        onDurationChange={(e) => setDur(e.currentTarget.duration)}
        onEnded={() => {
          if (nextEp && nextEp.Id !== id) nav(`/play/${nextEp.Id}`, { replace: true });
          else nav(-1);
        }}
        onError={() => !hls.current && setError('This file could not be played in this browser.')}
      />
      {!ready && !error && <Spinner full />}
      {error && (
        <div className="player__error">
          <p>{error}</p>
          <button className="btn" onClick={() => load({ startTicks: Math.round(time * TICKS_PER_SEC) })}>
            Retry
          </button>
        </div>
      )}

      <div className="player__top">
        <button className="iconbtn iconbtn--lg" onClick={() => nav(-1)} aria-label="Back">
          <IBack />
        </button>
        <div className="player__title">
          {it?.Type === 'Episode' ? (
            <>
              <b>{it.SeriesName}</b> <span>{episodeLabel(it)} · {it.Name}</span>
            </>
          ) : (
            <b>{it?.Name}</b>
          )}
        </div>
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
            <div className="seek__buf" style={{ transform: `scaleX(${totalDur ? buffered / totalDur : 0})` }} />
            <div className="seek__fill" style={{ transform: `scaleX(${totalDur ? time / totalDur : 0})` }} />
            <input
              type="range"
              min={0}
              max={totalDur || 0}
              step={1}
              value={time}
              aria-label="Seek"
              onChange={(e) => {
                const v = video.current;
                if (v) v.currentTime = Number(e.target.value);
                setTime(Number(e.target.value));
                poke();
              }}
            />
          </div>
          <span>-{fmt(totalDur - time)}</span>
        </div>
        <div className="controls">
          <button className="iconbtn iconbtn--lg" onClick={() => seek(-10)} aria-label="Back 10 seconds">
            <ISkip back />
          </button>
          <button className="iconbtn iconbtn--xl" onClick={toggle} aria-label={paused ? 'Play' : 'Pause'}>
            {paused ? <IPlay /> : <IPause />}
          </button>
          <button className="iconbtn iconbtn--lg" onClick={() => seek(10)} aria-label="Forward 10 seconds">
            <ISkip />
          </button>
          <div className="controls__spacer" />
          {plan.current && <span className="controls__method">{plan.current.playMethod === 'DirectPlay' ? 'Direct' : plan.current.playMethod === 'DirectStream' ? 'Remux' : 'Transcode'}</span>}
          {audios.length > 1 && (
            <button className="iconbtn iconbtn--lg" onClick={() => setPanel(panel === 'audio' ? null : 'audio')} aria-label="Audio">
              <IAudio />
            </button>
          )}
          {subs.length > 0 && (
            <button className="iconbtn iconbtn--lg" onClick={() => setPanel(panel === 'subs' ? null : 'subs')} aria-label="Subtitles">
              <ICC />
            </button>
          )}
          <button className="iconbtn iconbtn--lg" onClick={fullscreen} aria-label="Fullscreen">
            <IFull />
          </button>
        </div>
      </div>

      {panel && (
        <div className="player__panel">
          <h3>{panel === 'audio' ? 'Audio' : 'Subtitles'}</h3>
          {panel === 'subs' && (
            <button className={`panel__opt ${subIdx === -1 ? 'on' : ''}`} onClick={() => chooseSub(-1)}>
              Off
            </button>
          )}
          {(panel === 'audio' ? audios : subs).map((s) => (
            <button
              key={s.Index}
              className={`panel__opt ${(panel === 'audio' ? audioIdx : subIdx) === s.Index ? 'on' : ''}`}
              onClick={() => (panel === 'audio' ? chooseAudio(s.Index) : chooseSub(s.Index))}
            >
              {s.DisplayTitle ?? s.Language ?? `Track ${s.Index}`}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

