import { useCallback, useEffect, useRef, useState } from 'react';
import { SeekBar, trickplayStatus } from '../components/SeekBar';
import { setRemotePlayer, showMessage, type RemoteCommand } from '../lib/remote';
import { autoCap, capForNetwork, LADDER, ORIGINAL, rememberCap, shortLabel, speedLabel, stepBelow } from '../lib/autoQuality';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type Hls from 'hls.js';
import { api, episodeLabel, imageUrl, landscapeArt, JF, session, TICKS_PER_SEC, type Item, type MediaStream, type UserData } from '../api/jellyfin';
import { getPlayback, markUnplayable, measureNetwork, reportProgress, reportStart, reportStopped, stopEncoding, type PlaybackPlan } from '../api/playback';
import { IAirPlay, IBack, IBookmark, ICC, IFull, IFwd, IGear, IHeart, IPause, IPip, IPlay, IRedo, IRew, IStar, IUndo, IVol, IAudio, IClose, INextEp, IEpisodes, IParty, ISubsBubble, ISpeed, ISkip10 } from '../components/Icons';
import { Captions } from '../components/Captions';
import { firstRequest, isBurned, isForced, listedSubs, offTrack, rememberSub, startingSub, subsAreOff } from '../lib/subtitles';
import { Spinner } from '../components/Status';
import { PlayerLoader } from '../components/PlayerLoader';
import { VolumeBar } from '../components/VolumeBar';
import { PartyOverlay } from '../components/PartyOverlay';
import { PartyPanel } from '../components/PartyPanel';
import { PlayerVideo } from '../components/PlayerVideo';
import { TvPicker } from '../components/TvPicker';
import { endStill, hasAirPlay, isOnTv, isStill, parkAirVideo, setOnTv } from '../lib/airplay';
import { tvBase } from '../lib/config';
import { useBack } from '../lib/back';
import { control, createParty } from '../lib/party';
import { usePartyPlayer } from '../lib/usePartyPlayer';
import { titleOf, useItem } from '../lib/partyPlan';
import { ampOf, BOOSTS, canBoost } from '../lib/boost';
import { duckLevel, onDuck, useVoice } from '../lib/voice';
import { CamFloats } from '../components/PartyCams';
import { MicButton, VoiceTalkers } from '../components/PartyVoice';
import { clockFor, movieTime, watchShift } from '../lib/movieClock';
import { playsHlsItself, recoverHls } from '../lib/hlsErrors';
import { refreshUserData } from '../lib/refresh';
import { hasKeys } from '../lib/input';
import { languageName, trackLabel } from '../lib/tracks';
import { useTheme } from '../lib/theme';

type WebkitVideo = HTMLVideoElement & {
  webkitShowPlaybackTargetPicker?: () => void;
  webkitCurrentPlaybackTargetIsWireless?: boolean;
  webkitEnterFullscreen?: () => void;
  webkitSupportsPresentationMode?: (m: string) => boolean;
  webkitSetPresentationMode?: (m: string) => void;
};

type Menu =
  | null | 'settings' | 'subs' | 'audio' | 'speed' | 'quality' | 'aspect' | 'repeat' | 'info' | 'keys' | 'boost' | 'tv' | 'party'
  // themed panels
  | 'nf-lang' | 'nf-speed' | 'episodes' | 'ap-speed' | 'ap-info' | 'ap-rec' | 'ap-next' | 'pv-lang' | 'ds-lang';
const PANELS = new Set<Menu>(['nf-lang', 'nf-speed', 'episodes', 'ap-speed', 'ap-info', 'ap-rec', 'ap-next', 'pv-lang', 'ds-lang']);
/** Track name; forced subtitles only carry foreign-language lines, so say so. */
const SHORTCUTS = [
  ['Space', 'Play or pause'],
  ['← →', 'Back or forward 10 s'],
  ['L', 'Forward 30 s'],
  ['0 to 9', 'Jump to 0% to 90%'],
  ['↑ ↓', 'Volume'],
  ['M', 'Mute'],
  ['C', 'Subtitles'],
  ['F', 'Fullscreen'],
  ['Esc', 'Leave'],
];
const SUB_SIZES = { small: 'Small', medium: 'Medium', large: 'Large' } as const;
type SubSize = keyof typeof SUB_SIZES;
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const ASPECTS = { contain: 'Auto', cover: 'Cover', fill: 'Stretch' } as const;


/** Stays on for the next video, but not after a reload, so it can't surprise anyone days later. */
let lastBoost = 1;
const boostLabel = (b: number) => (b === 1 ? 'Off' : `${b * 100}%`);

export default function Player() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const startTicks = Number(params.get('t') ?? 0);
  const nav = useNavigate();
  const leave = useBack();
  const qc = useQueryClient();
  const video = useRef<WebkitVideo>(null);
  const hls = useRef<Hls | null>(null);
  const plan = useRef<PlaybackPlan | null>(null);
  /** The stream is made for a TV (AirPlay). Stays true while Safari briefly drops the TV during a stream change. */
  const wireless = useRef(isOnTv()); // chosen before the movie was
  const tv = useRef({ settled: false, timer: 0, expect: () => {} });
  /**
   * The real position in ticks. Not read from the video when needed, because its clock says 0 until a stream has
   * loaded (which would erase the resume point), and React has already let go of the video when the page closes.
   */
  const pos = useRef(0);
  /** Goes up with every load and when the page closes, so an answer that arrives late is dropped. */
  const gen = useRef(0);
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
  const [boost, setBoost] = useState(lastBoost);
  const [speed, applySpeed] = useState(1);
  const [aspect, setAspect] = useState<keyof typeof ASPECTS>('contain');
  const [repeat, setRepeat] = useState(false);
  const [quality, setQuality] = useState<number | undefined>(() => Number(localStorage.getItem('vigfin.quality')) || undefined);
  const [autoBps, setAutoBps] = useState(autoCap);
  const [toast, setToast] = useState('');
  const [started, setStarted] = useState(false);
  const abr = useRef({ loadedAt: 0, seekAt: 0, stallAt: 0, stalls: [] as number[], timer: 0, maxUsed: 0, probing: false, serverToast: false });
  const [netBps, setNetBps] = useState<number>();
  const [airplayOn, setAirplayOn] = useState(isOnTv);
  const [method, setMethod] = useState('');
  const hideTimer = useRef<number | undefined>(undefined);
  const skin = useTheme();
  const [subSize, setSubSize] = useState<SubSize>(() => (localStorage.getItem('vigfin.subsize') as SubSize) || 'medium');
  const menuOpen = useRef(false);
  menuOpen.current = menu !== null;

  const item = useQuery({ queryKey: ['item', id], queryFn: () => api.item(id) });
  const it = item.data;

  // keep latest values for event handlers without re-binding
  const live = useRef({ audioIdx, subIdx, quality, autoBps, volume });
  live.current = { audioIdx, subIdx, quality, autoBps, volume };

  const reopen = useRef(() => {});
  const party = usePartyPlayer(video, id, { canNudge: () => !wireless.current, onRate: applySpeed, reopen: () => reopen.current() });
  const { toggle: partyToggle, seek: partySeek, loadAt: partyLoadAt } = party;
  const setSpeed = (x: number) => void (party.rate(x) || applySpeed(x));
  const [chat, setChat] = useState(true);
  const [unread, setUnread] = useState(0);
  const chatOpen = party.active && chat;

  const report = useCallback(
    (extra: Partial<{ IsPaused: boolean }> = {}) => {
      const p = plan.current;
      const v = video.current;
      if (!p) return null;
      return {
        ItemId: id,
        MediaSourceId: p.source.Id,
        PlaySessionId: p.playSessionId,
        PositionTicks: pos.current,
        CanSeek: true,
        ...(v ? { IsPaused: v.paused, IsMuted: v.muted, VolumeLevel: Math.round(live.current.volume * 100) } : {}),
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
      const me = ++gen.current;
      // in a watch party: open it where the others are, and let the party decide when it plays
      const joinAt = partyLoadAt();
      if (joinAt !== undefined) opts = { ...opts, startTicks: joinAt ?? opts.startTicks, autoplay: false };
      setReady(false);
      // keep the current picture on screen while the new stream loads (quality/audio changes)
      if (v.readyState >= 2 && v.videoWidth && !isStill(v)) {
        try {
          const c = document.createElement('canvas');
          c.width = v.videoWidth;
          c.height = v.videoHeight;
          c.getContext('2d')!.drawImage(v, 0, 0);
          v.poster = c.toDataURL('image/jpeg', 0.85);
        } catch {
          /* cross-origin or not ready: fall back to black */
        }
      }
      setError('');
      pos.current = opts.startTicks;
      const prev = plan.current;
      const airplay = wireless.current;
      try {
        const base = airplay ? await tvBase() : undefined;
        const ask = (subtitleIndex?: number) =>
          getPlayback(id, { startTicks: opts.startTicks, audioIndex: opts.audioIndex, subtitleIndex, maxBitrate: opts.maxBitrate, airplay, base });
        let p = await ask(opts.subtitleIndex ?? firstRequest());
        if (opts.subtitleIndex === undefined) {
          const d = startingSub(p.source.MediaStreams, p.source.DefaultSubtitleStreamIndex);
          // the server was about to draw a different track into the picture: ask again without it
          if (d !== p.source.DefaultSubtitleStreamIndex && isBurned(p.source.DefaultSubtitleStreamIndex, p.source.MediaStreams)) p = await ask(d);
          setSubIdx(d);
          live.current.subIdx = d;
        }
        if (prev && prev.playMethod === 'Transcode') stopEncoding(prev.playSessionId);
        if (me !== gen.current) {
          if (p.playMethod === 'Transcode') stopEncoding(p.playSessionId);
          return;
        }
        plan.current = p;
        abr.current.maxUsed = opts.maxBitrate ?? 120_000_000;
        abr.current.loadedAt = performance.now();
        setMethod(p.playMethod);
        setStreams(p.source.MediaStreams ?? []);
        if (opts.audioIndex === undefined) setAudioIdx(p.source.DefaultAudioStreamIndex);
        hls.current?.destroy();
        hls.current = null;
        v.querySelectorAll('track').forEach((t) => t.remove());
        const startAt = opts.startTicks / TICKS_PER_SEC;
        tv.current.settled = false;
        endStill(v);
        // Safari (Mac, iPhone, iPad) plays HLS natively, which is also what makes AirPlay work.
        if (p.isHls && !playsHlsItself(v)) {
          const { default: HlsCtor } = await import('hls.js/dist/hls.light.mjs');
          if (me !== gen.current) return;
          const h = new HlsCtor({ startPosition: startAt, maxBufferLength: 30, backBufferLength: 30, enableWorker: true });
          watchShift(v, h);
          recoverHls(h, HlsCtor, p.url, () => me === gen.current && setError('The video stopped loading. The server may be busy or out of reach.'));
          h.loadSource(p.url);
          h.attachMedia(v);
          hls.current = h;
        } else {
          watchShift(v);
          v.src = p.url;
          v.addEventListener('loadedmetadata', () => (v.currentTime = startAt), { once: true });
        }
        if (airplay) tv.current.expect();
        else {
          for (const s of p.source.MediaStreams ?? []) {
            if (s.Type === 'Subtitle' && s.DeliveryMethod === 'External' && s.DeliveryUrl) {
              const t = document.createElement('track');
              t.kind = 'subtitles';
              t.label = trackLabel(s);
              t.srclang = s.Language ?? 'und';
              t.dataset.src = s.DeliveryUrl.startsWith('http') ? s.DeliveryUrl : `${JF}${s.DeliveryUrl}`; // Captions fetches it when chosen
              t.dataset.index = String(s.Index);
              v.appendChild(t);
            }
          }
        }
        if (opts.autoplay !== false) v.play().catch(() => setPaused(true));
        setReady(true);
        reportStart({ ...report()!, PositionTicks: opts.startTicks });
      } catch (e) {
        if (me === gen.current) setError(e instanceof Error ? e.message : 'Playback failed');
      }
    },
    [id, report, partyLoadAt],
  );

  const reloadHere = useCallback(
    (o: { audioIndex?: number; subtitleIndex?: number; maxBitrate?: number; autoplay?: boolean } = {}) => {
      const v = video.current!;
      load({
        startTicks: pos.current,
        audioIndex: o.audioIndex ?? live.current.audioIdx,
        subtitleIndex: o.subtitleIndex ?? live.current.subIdx,
        maxBitrate: 'maxBitrate' in o ? o.maxBitrate : (live.current.quality ?? live.current.autoBps),
        autoplay: o.autoplay ?? !v.paused,
      });
    },
    [load],
  );
  reopen.current = reloadHere;

  // initial load + cleanup
  useEffect(() => {
    // a new episode in the same player: don't act on the clock of the one before
    setTime(startTicks / TICKS_PER_SEC);
    setDur(0);
    setBuffered(0);
    const stop = () => {
      const r = report();
      const p = plan.current;
      if (p?.playMethod === 'Transcode') stopEncoding(p.playSessionId);
      return r && reportStopped(r);
    };
    // closing or reloading the tab skips the clean-up below, which left the server encoding and the last seconds unsaved
    const onHide = () => void stop();
    // back from the browser's page cache, where the server has already dropped the stream
    const onShow = (e: PageTransitionEvent) => e.persisted && reloadHere();
    addEventListener('pagehide', onHide);
    addEventListener('pageshow', onShow);
    const v = video.current;
    if (v) {
      v.setAttribute('x-webkit-airplay', 'allow');
    }
    // no subtitle given: the remembered choice carries over to the next episode/movie ("off" stays off)
    load({ startTicks, maxBitrate: quality ?? autoBps });
    return () => {
      gen.current++;
      removeEventListener('pagehide', onHide);
      removeEventListener('pageshow', onShow);
      const saved = stop();
      plan.current = null;
      tv.current.settled = false; // taking the movie out isn't the TV being switched off
      window.clearTimeout(abr.current.timer);
      hls.current?.destroy();
      hls.current = null;
      if (v) {
        v.removeAttribute('src');
        v.load();
        if (!v.isConnected) parkAirVideo(v);
      }
      // once the server has the final position, or Continue Watching would show the old one
      Promise.resolve(saved).then(() => refreshUserData(qc));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // AirPlay (Safari only). When the target becomes an Apple TV, re-issue the stream with an Apple TV
  // friendly profile and an absolute LAN URL, because the Apple TV fetches the video itself.
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    // Safari only looks for AirPlay devices while something listens for them; the button shows either way
    const onAvail = () => {};
    const onWireless = () => {
      const t = tv.current;
      window.clearTimeout(t.timer);
      if (v.webkitCurrentPlaybackTargetIsWireless) {
        setOnTv(true);
        if (wireless.current) {
          t.settled = true; // the TV picked up the stream made for it
          return;
        }
        wireless.current = true;
        setAirplayOn(true);
        reloadHere();
        return;
      }
      if (!wireless.current) return;
      // Every new stream makes Safari report "TV off", then "on" again once the stream is ready. Reloading on that
      // "off" would start another stream and loop forever, so only believe it when it lasts.
      giveUp(t.settled);
    };
    const giveUp = (settled: boolean) => {
      const t = tv.current;
      window.clearTimeout(t.timer);
      t.timer = window.setTimeout(
        () => {
          if (v.webkitCurrentPlaybackTargetIsWireless) return;
          wireless.current = false;
          setAirplayOn(false);
          setOnTv(false);
          if (settled) reloadHere();
          // no automatic reload from here on: it could loop
          else if (!v.paused && v.readyState >= 3) showMessage(undefined, "The TV isn't connected any more, so this plays here.", 6000);
          else setError('The TV did not start this video.');
        },
        settled ? 1500 : 30_000,
      );
    };
    tv.current.expect = () => giveUp(false);
    v.addEventListener('webkitplaybacktargetavailabilitychanged', onAvail);
    v.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', onWireless);
    return () => {
      window.clearTimeout(tv.current.timer);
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

  // Keep the spot in the address (?t=) so a browser reload resumes right here instead of restarting.
  useEffect(() => {
    const save = () => {
      const r = report();
      if (!r || !ready || !r.PositionTicks) return;
      const u = new URL(location.href);
      u.searchParams.set('t', String(r.PositionTicks));
      history.replaceState(history.state, '', u);
    };
    const t = window.setInterval(save, 3000);
    addEventListener('pagehide', save);
    return () => {
      window.clearInterval(t);
      removeEventListener('pagehide', save);
    };
  }, [report, ready]);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    v.muted = muted;
    const apply = () => {
      const level = volume * duckLevel();
      const amp = ampOf(v, boost > 1);
      if (amp) amp.set(boost, muted ? 0 : level);
      else v.volume = level;
    };
    apply();
    localStorage.setItem('vigfin.volume', String(volume));
    // quieter while someone in the voice chat talks
    return onDuck(apply);
  }, [volume, muted, boost]);
  useEffect(() => {
    const v = video.current;
    return () => void (v && !v.isConnected && ampOf(v)?.close());
  }, []);
  const chooseBoost = (b: number) => {
    setMenu(null);
    lastBoost = b;
    setBoost(b);
    if (b > 1) setMuted(false);
  };
  useEffect(() => {
    if (video.current) video.current.playbackRate = speed;
  }, [speed, ready]);
  useEffect(() => {
    if (video.current) video.current.loop = repeat && !party.active;
  }, [repeat, party.active]);

  const poke = useCallback(() => {
    setUi(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      if (menuOpen.current) return; // never hide while a settings menu is open
      if (!video.current?.paused) {
        setUi(false);
        setMenu(null);
      }
    }, 3000);
  }, []);

  useEffect(() => setStarted(false), [id]);

  // restart the auto-hide countdown once a menu closes
  useEffect(() => {
    if (!menu) poke();
  }, [menu, poke]);

  const toggle = useCallback(() => {
    const v = video.current;
    if (!v) return;
    if (partyToggle()) return poke();
    if (v.paused) v.play();
    else v.pause();
    poke();
  }, [poke, partyToggle]);

  const totalRef = useRef(0);
  const seekTo = useCallback(
    (t: number) => {
      const v = video.current;
      if (!v) return;
      if (!partySeek(t)) v.currentTime = Math.max(0, Math.min(v.duration || Infinity, clockFor(v, t)));
      const at = Math.max(0, movieTime(v));
      setTime(at);
      pos.current = Math.round(at * TICKS_PER_SEC);
      poke();
    },
    [poke, partySeek],
  );
  const seek = useCallback((d: number) => seekTo((video.current ? movieTime(video.current) : 0) + d), [seekTo]);

  const chapters = (it?.Chapters ?? []).map((c) => c.StartPositionTicks / TICKS_PER_SEC).filter((t) => t > 1);
  const chapterJump = (dir: 1 | -1) => {
    const t = video.current ? movieTime(video.current) : 0;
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
    else if (root.requestFullscreen)
      root
        .requestFullscreen()
        .then(() => {
          // phones: turn sideways like a real video app (no-op where the browser doesn't allow it)
          if (matchMedia('(pointer: coarse)').matches) (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape').catch(() => {});
        })
        .catch(() => {});
    else v?.webkitEnterFullscreen?.(); // iPhone
  }, []);

  const [isFull, setIsFull] = useState(() => !!document.fullscreenElement);
  useEffect(() => {
    const on = () => setIsFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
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
      if (e.ctrlKey || e.metaKey || e.altKey) return; // browser shortcuts like Ctrl+F and Ctrl+C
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
      else if (/^[0-9]$/.test(e.key) && tag !== 'INPUT' && video.current?.duration) seekTo((totalRef.current * Number(e.key)) / 10);
      else if (e.key === '?') setMenu((m) => (m === 'keys' ? null : 'keys'));
      else if (e.key === 'c') setMenu((m) => (m === 'subs' ? null : 'subs'));
      else if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'BrowserBack') {
        if (menu) setMenu(null);
        else if (!document.fullscreenElement) leave();
      }
      poke();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [toggle, seek, seekTo, fullscreen, leave, poke, menu]);

  // favorite / watchlist from the player
  const setUserData = (ud: UserData) => qc.setQueryData<Item>(['item', id], (old) => (old ? { ...old, UserData: { ...old.UserData, ...ud } } : old));
  const cantSave = () => showMessage(undefined, "That couldn't be saved. Try again in a moment.", 4000);
  const toggleFav = () => it && api.setFavorite(id, !it.UserData?.IsFavorite).then(setUserData, cantSave);
  const toggleWatch = () => it && api.setLiked(id, !it.UserData?.Likes).then(setUserData, cantSave);

  const chooseAudio = (idx: number) => {
    setMenu(null);
    if (idx === audioIdx) return;
    setAudioIdx(idx);
    reloadHere({ audioIndex: idx });
  };
  const chooseSub = (picked: number) => {
    setMenu(null);
    const idx = picked === -1 ? offTrack(streams) : picked;
    const s = streams.find((x) => x.Index === idx);
    const wasServer = streams.find((x) => x.Index === subIdx)?.DeliveryMethod !== 'External' && subIdx !== -1;
    setSubIdx(idx);
    rememberSub(idx, streams);
    // image subs (PGS etc) and AirPlay need the server; text subs switch instantly in the browser
    if ((s && s.DeliveryMethod !== 'External') || wasServer || wireless.current) reloadHere({ subtitleIndex: idx });
  };
  const chooseQuality = (bps?: number) => {
    setMenu(null);
    setQuality(bps);
    if (bps) localStorage.setItem('vigfin.quality', String(bps));
    else localStorage.removeItem('vigfin.quality');
    reloadHere({ maxBitrate: bps ?? autoBps });
  };

  /** Bitrate that is really streaming: the file's own rate when direct playing, else the cap. */
  const actualBps = () => {
    const p = plan.current;
    const cap = abr.current.maxUsed || 120_000_000;
    const src = p?.source.Bitrate;
    if (!p) return cap;
    return p.playMethod === 'Transcode' ? Math.min(cap, src ?? cap) : (src ?? cap);
  };
  const applyAuto = (cap: number, msg: string) => {
    rememberCap(cap);
    setAutoBps(cap);
    live.current.autoBps = cap;
    abr.current.stalls = [];
    setToast(msg);
    window.setTimeout(() => setToast(''), 5000);
    reloadHere({ maxBitrate: cap });
  };
  /**
   * Auto: playback rebuffered. Measure the real connection first, then decide whether the
   * connection or the server is the bottleneck.
   */
  const stepDown = async () => {
    const a = abr.current;
    const p = plan.current;
    if (live.current.quality !== undefined || wireless.current || !p || a.probing) return;
    a.probing = true;
    const net = await measureNetwork(id, p.source.Id);
    a.probing = false;
    if (net) setNetBps(net);
    const actual = actualBps();
    const src = p.source.Bitrate ?? actual;
    if (net && net > actual * 1.5) {
      // The connection has room to spare, so the server is what is slow (usually re-encoding).
      if (p.playMethod === 'Transcode' && a.maxUsed < ORIGINAL && net > src * 1.3) {
        applyAuto(ORIGINAL, `Your connection is fine (${speedLabel(net)}). The server couldn't re-encode fast enough, so this switched to Original.`);
      } else if (!a.serverToast) {
        a.serverToast = true;
        setToast(`Buffering is coming from the server, not your connection (${speedLabel(net)})`);
        window.setTimeout(() => setToast(''), 5000);
      }
      return;
    }
    const next = net ? capForNetwork(net) : stepBelow(actual);
    if (!next || next >= actual * 0.97) return;
    applyAuto(next, net ? `Your connection measured ${speedLabel(net)}, so quality was set to ${shortLabel(next)}` : `Buffering, so quality was lowered to ${shortLabel(next)}`);
  };
  const ignoringStalls = () => {
    const a = abr.current;
    const now = performance.now();
    return now - a.loadedAt < 6000 || now - a.seekAt < 4000 || video.current?.seeking;
  };

  const audios = streams.filter((s) => s.Type === 'Audio');
  const subs = listedSubs(streams);
  const subsOff = subsAreOff(subIdx, streams);
  // a forced track only shows during foreign-language parts, so the CC button doesn't light up for it
  const subsShown = !subsOff && !subs.some((x) => x.Index === subIdx && isForced(x));
  const vstream = streams.find((s) => s.Type === 'Video');
  const isEp = it?.Type === 'Episode';
  const seasonEps = useQuery({
    queryKey: ['episodes', it?.SeriesId, it?.SeasonId],
    queryFn: () => api.episodes(it!.SeriesId!, it!.SeasonId!),
    enabled: isEp && !!it?.SeriesId && !!it?.SeasonId,
    staleTime: 300_000,
  });
  const eps = seasonEps.data?.Items ?? [];
  const epIdx = eps.findIndex((e) => e.Id === id);
  // last of the season: carry on with the next one
  const nextSeason = useQuery({
    queryKey: ['episodes', 'after', id],
    queryFn: () => api.episodeAfter(it!.SeriesId!, id),
    enabled: isEp && !!it?.SeriesId && seasonEps.isFetched && epIdx === eps.length - 1,
    staleTime: 300_000,
  });
  // what the party picked goes before the next episode
  const queued = party.active ? party.party.queue[0] : undefined;
  const queuedItem = useItem(queued?.item).data;
  const upNext = queued ? queuedItem : ((epIdx >= 0 ? eps[epIdx + 1] : undefined) ?? nextSeason.data ?? undefined);
  const similar = useQuery({ queryKey: ['similar', it?.SeriesId ?? id], queryFn: () => api.similar(it?.SeriesId ?? id), enabled: menu === 'ap-rec' && !!it });
  const goTo = (target: string) => void (party.next(target) || nav(`/play/${target}`, { replace: true }));
  const goNext = () => (queued ? void party.skip(queued.id) : upNext && goTo(upNext.Id));
  const nextLabel = upNext && upNext.Type !== 'Episode' ? 'Play next' : 'Next Episode';
  const segs = useQuery({ queryKey: ['segments', id], queryFn: () => api.segments(id), staleTime: Infinity });
  const seg = segs.data?.find((x) => time >= x.start && time < x.end - 0.5);
  const SKIP_LABEL: Record<string, string> = { Intro: 'Skip Intro', Recap: 'Skip Recap', Preview: 'Skip Preview', Commercial: 'Skip Ad', Outro: 'Skip Credits' };
  const skipToNext = seg?.type === 'Outro' && !!upNext;
  const showNext = upNext && dur > 0 && time > dur - 45 && !skipToNext;

  // Remote control from the Jellyfin dashboard / other Jellyfin apps
  const remote = useRef<(c: RemoteCommand) => void>(() => {});
  remote.current = (c) => {
    const v = video.current;
    if (!v) return;
    if (c.type === 'playstate') {
      switch (c.command) {
        case 'PlayPause':
          toggle();
          break;
        case 'Pause':
          if (!party.pause()) v.pause();
          break;
        case 'Unpause':
          if (!party.play()) v.play();
          break;
        case 'Stop':
          leave();
          break;
        case 'Seek':
          if (c.seekTicks !== undefined) seekTo(c.seekTicks / TICKS_PER_SEC);
          break;
        case 'NextTrack':
          goNext();
          break;
        case 'PreviousTrack':
          seekTo(0);
          break;
        case 'FastForward':
          seek(30);
          break;
        case 'Rewind':
          seek(-10);
          break;
      }
      poke();
      return;
    }
    const a = c.args;
    switch (c.name) {
      case 'SetVolume':
        setVolume(Math.max(0, Math.min(1, Number(a.Volume) / 100)));
        setMuted(false);
        break;
      case 'VolumeUp':
        setVolume((x) => Math.min(1, x + 0.05));
        break;
      case 'VolumeDown':
        setVolume((x) => Math.max(0, x - 0.05));
        break;
      case 'Mute':
        setMuted(true);
        break;
      case 'Unmute':
        setMuted(false);
        break;
      case 'ToggleMute':
        setMuted((m) => !m);
        break;
      case 'SetAudioStreamIndex':
        chooseAudio(Number(a.Index));
        break;
      case 'SetSubtitleStreamIndex':
        chooseSub(Number(a.Index));
        break;
      case 'ToggleFullscreen':
        fullscreen();
        break;
    }
    poke();
  };
  useEffect(() => {
    setRemotePlayer((c) => remote.current(c));
    return () => setRemotePlayer(null);
  }, []);
  const totalDur = dur || (it?.RunTimeTicks ?? 0) / TICKS_PER_SEC;
  totalRef.current = totalDur;
  const ends = totalDur ? new Date(Date.now() + ((totalDur - time) / speed) * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  const title = it ? (it.Type === 'Episode' ? `${it.SeriesName} · ${episodeLabel(it)} · ${it.Name}` : `${it.Name}${it.ProductionYear ? ` (${it.ProductionYear})` : ''}`) : '';
  const outRes = video.current?.videoHeight ? `${video.current.videoHeight >= 2000 ? '4K' : `${video.current.videoHeight}p`}` : '';
  const autoNow = [outRes, method === 'Transcode' ? shortLabel(actualBps()) : 'Original'].filter(Boolean).join(' · ');
  const qualityLabel = quality ? shortLabel(quality) : `Auto (${autoNow})`;
  const volLevel = muted ? 0 : volume;
  const transcodeWhy = (() => {
    const u = plan.current?.url;
    const r = u ? new URL(u, location.origin).searchParams.get('TranscodeReasons') : null;
    return r ? r.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/,/g, ', ') : '';
  })();
  const runtimeLabel = totalDur ? `${Math.floor(totalDur / 3600) ? `${Math.floor(totalDur / 3600)}h ` : ''}${Math.round((totalDur % 3600) / 60)}m` : '';

  // ---------- shared pieces for the themed player layouts ----------
  const showName = it ? (isEp ? (it.SeriesName ?? '') : it.Name) : '';
  const seekBar = (
    <SeekBar
      time={time}
      total={totalDur}
      buffered={buffered}
      chapters={chapters}
      item={it}
      sourceId={plan.current?.source.Id}
      onSeek={seekTo}
      onActivity={poke}
    />
  );
  const volBar = (
    <VolumeBar
      level={volLevel}
      onChange={(v) => {
        setVolume(v);
        setMuted(false);
      }}
    />
  );
  const muteBtn = (
    <button className="pbtn" onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Unmute' : 'Mute'} title={muted ? 'Unmute' : 'Mute'}>
      <IVol level={volLevel} />
    </button>
  );
  const flip = (m: Menu) => setMenu(menu === m ? null : m);
  const btn = (label: string, icon: React.ReactNode, onClick: () => void, extra = '') => (
    <button className={`pbtn ${extra}`} onClick={onClick} aria-label={label} title={label}>
      {icon}
    </button>
  );
  const playBtn = (extra = '') => btn(paused ? 'Play' : 'Pause', paused ? <IPlay /> : <IPause />, toggle, `pbtn--play ${extra}`);
  const back10 = (extra = '') => btn('Back 10 seconds', <ISkip10 back />, () => seek(-10), extra);
  const fwd10 = (extra = '') => btn('Forward 10 seconds', <ISkip10 />, () => seek(10), extra);
  // always offered, like the real apps; lists "Off" when the file has no subtitles
  const hasLang = true;
  const canPip = !!(document.pictureInPictureEnabled || video.current?.webkitSupportsPresentationMode);
  const voice = useVoice();
  const lastMsg = party.party.log[party.party.log.length - 1];
  useEffect(() => {
    if (chatOpen) setUnread(0);
    else if (lastMsg?.text !== undefined && lastMsg.user !== session().userId) setUnread((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastMsg?.id, chatOpen]);
  const startParty = () => {
    setMenu(null);
    video.current?.pause();
    setChat(true);
    createParty(id, pos.current / TICKS_PER_SEC).catch((e: Error) => showMessage(undefined, e.message || "The watch party couldn't start.", 5000));
  };
  const partyBtn = (
    <button
      className={`pbtn pbtn--party ${chatOpen ? 'pbtn--on' : ''}`}
      onClick={() => (party.active ? setChat((x) => !x) : flip('party'))}
      aria-label={party.active ? (chat ? 'Hide party chat' : 'Show party chat') : 'Watch party'}
      title="Watch party"
    >
      <IParty />
      {party.active && !chatOpen && unread > 0 && <i>{unread > 9 ? '9+' : unread}</i>}
    </button>
  );
  const tvBtn = hasAirPlay
    ? btn('AirPlay', <IAirPlay />, () => video.current?.webkitShowPlaybackTargetPicker?.(), airplayOn ? 'pbtn--on' : '')
    : btn('Play on a TV', <IAirPlay />, () => flip('tv'), menu === 'tv' ? 'pbtn--on' : '');
  const airplayBtn = (
    <>
      {party.active && voice.status === 'on' && !chatOpen && <MicButton className="pbtn" />}
      {partyBtn}
      {tvBtn}
    </>
  );
  const settingsBtn = (extra = '') => btn('Settings', <IGear />, () => setMenu(menu ? null : 'settings'), `${extra} ${menu === 'settings' ? 'pbtn--on' : ''}`);
  const fullBtn = (extra = '') => btn(isFull ? 'Exit fullscreen' : 'Fullscreen', <IFull on={isFull} />, fullscreen, extra);
  const LangCol = ({ title, kind }: { title: string; kind: 'audio' | 'subs' }) => (
    <div className="lang__col">
      <h3>{title}</h3>
      {kind === 'subs' && (
        <button className={`lang__opt ${subsOff ? 'on' : ''}`} onClick={() => chooseSub(-1)}>
          Off
        </button>
      )}
      {kind === 'subs' && !subs.length && <span className="lang__none">None in this file</span>}
      {(kind === 'subs' ? subs : audios).map((s) => {
        const on = kind === 'subs' ? subIdx === s.Index : audioIdx === s.Index;
        return (
          <button key={s.Index} className={`lang__opt ${on ? 'on' : ''}`} onClick={() => (kind === 'subs' ? chooseSub(s.Index) : chooseAudio(s.Index))}>
            {trackLabel(s, streams)}
          </button>
        );
      })}
    </div>
  );
  const SubStyleCol = () => (
    <div className="lang__col">
      <h3>Subtitle Style</h3>
      {(Object.keys(SUB_SIZES) as SubSize[]).map((k) => (
        <button
          key={k}
          className={`lang__opt ${subSize === k ? 'on' : ''}`}
          onClick={() => {
            setSubSize(k);
            localStorage.setItem('vigfin.subsize', k);
          }}
        >
          {SUB_SIZES[k]}
        </button>
      ))}
    </div>
  );
  const epThumb = (e: Item, w: number) => (e.ImageTags?.Primary ? imageUrl(e.Id, 'Primary', { tag: e.ImageTags.Primary, width: w }) : landscapeArt(e, w).src);
  const EpisodeList = () => (
    <>
      <h3>{it?.ParentIndexNumber !== undefined ? `Season ${it.ParentIndexNumber}` : 'Episodes'}</h3>
      <div className="eplist">
        {eps.map((e) => {
          const on = e.Id === id;
          const src = on ? epThumb(e, 320) : undefined;
          return (
            <button key={e.Id} className={`eplist__ep ${on ? 'on' : ''}`} onClick={() => (on ? setMenu(null) : goTo(e.Id))}>
              <span className="eplist__n">{e.IndexNumber}</span>
              <span className="eplist__name">{e.Name}</span>
              {on && (
                <span className="eplist__more">
                  {src && <img src={src} alt="" loading="lazy" />}
                  {e.Overview && <span>{e.Overview}</span>}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </>
  );
  const Tray = ({ items, play }: { items: Item[]; play: boolean }) => (
    <div className="aptray__row">
      {items.map((x) => {
        const src = play ? epThumb(x, 400) : landscapeArt(x, 400).src;
        return (
          <button key={x.Id} className="aptray__card" onClick={() => (play ? goTo(x.Id) : nav(`/item/${x.Id}`))}>
            <span className="aptray__img">{src && <img src={src} alt="" loading="lazy" />}</span>
            <span className="aptray__t">{play && x.IndexNumber !== undefined ? `${x.IndexNumber}. ${x.Name}` : x.Name}</span>
          </button>
        );
      })}
    </div>
  );

  let skinUi: React.ReactNode = null;
  if (skin === 'netflix') {
    skinUi = (
      <>
        <div className="player__top nfp__top">
          {btn('Back', <IBack />, leave, 'nfp__back')}
          <div className="controls__spacer" />
          {airplayBtn}
        </div>
        <div className="player__bottom nfp">
          {seekBar}
          <div className="controls nfp__controls">
            {playBtn()}
            {back10()}
            {fwd10()}
            <div className="nfvol">
              <div className="nfvol__pop">{volBar}</div>
              {muteBtn}
            </div>
            <div className="nfp__title">
              <b>{showName}</b>
              {isEp && it && (
                <span>
                  {episodeLabel(it)} {it.Name}
                </span>
              )}
            </div>
            <div className="controls__spacer" />
            {upNext && btn(nextLabel, <INextEp />, goNext)}
            {isEp && eps.length > 0 && btn('Episodes', <IEpisodes />, () => flip('episodes'), menu === 'episodes' ? 'pbtn--on' : '')}
            {hasLang && btn('Audio & Subtitles', <ISubsBubble />, () => flip('nf-lang'), menu === 'nf-lang' ? 'pbtn--on' : '')}
            {btn('Playback Speed', <ISpeed />, () => flip('nf-speed'), menu === 'nf-speed' ? 'pbtn--on' : '')}
            {settingsBtn()}
            {fullBtn()}
          </div>
        </div>
      </>
    );
  } else if (skin === 'apple') {
    skinUi = (
      <>
        <div className="player__top app__top">
          {btn('Close', <IClose />, leave, 'app__round')}
          <div className="controls__spacer" />
          {airplayBtn}
          <div className="volume app__vol">
            {muteBtn}
            {volBar}
          </div>
        </div>
        <div className="player__mid app__mid">
          {back10()}
          {playBtn()}
          {fwd10()}
        </div>
        <div className="player__bottom app">
          <div className="app__row">
            <div className="app__titles">
              <div className="app__show">{isEp ? showName : [it?.ProductionYear, it?.OfficialRating, it?.Genres?.[0]].filter(Boolean).join(' · ')}</div>
              <div className="app__name">{it?.Name}</div>
            </div>
            <div className="app__btns">
              {btn('Playback Speed', <ISpeed />, () => flip('ap-speed'), `app__round ${menu === 'ap-speed' ? 'pbtn--on' : ''}`)}
              {btn('Subtitles', <ICC />, () => flip('subs'), `app__round ${subsShown ? 'pbtn--on' : ''}`)}
              {audios.length > 1 && btn('Audio', <IAudio />, () => flip('audio'), 'app__round')}
              {canPip && btn('Picture in Picture', <IPip />, pip, 'app__round')}
              {settingsBtn('app__round')}
              {fullBtn('app__round')}
            </div>
          </div>
          {seekBar}
          <div className="app__tabs">
            <button className={menu === 'ap-info' ? 'on' : ''} onClick={() => flip('ap-info')}>
              Info
            </button>
            <button className={menu === 'ap-rec' ? 'on' : ''} onClick={() => flip('ap-rec')}>
              Recommended
            </button>
            {isEp && epIdx >= 0 && epIdx < eps.length - 1 && (
              <button className={menu === 'ap-next' ? 'on' : ''} onClick={() => flip('ap-next')}>
                Up Next
              </button>
            )}
          </div>
          {menu === 'ap-info' && it && (
            <div className="aptray aptray--info">
              <div>
                <b>{isEp ? `${showName}: ${episodeLabel(it)}` : it.Name}</b>
                <span>{[it.ProductionYear, it.OfficialRating, runtimeLabel, it.Genres?.slice(0, 2).join(', ')].filter(Boolean).join(' · ')}</span>
              </div>
              <p>{it.Overview}</p>
            </div>
          )}
          {menu === 'ap-rec' && (
            <div className="aptray">{similar.data ? Tray({ items: similar.data.Items.slice(0, 12), play: false }) : <Spinner />}</div>
          )}
          {menu === 'ap-next' && (
            <div className="aptray">
              {Tray({ items: eps.slice(epIdx + 1), play: true })}
            </div>
          )}
        </div>
      </>
    );
  } else if (skin === 'prime') {
    skinUi = (
      <>
        <div className="player__top pvp__top">
          <div className="pvp__title">
            <b>{showName}</b>
            {isEp && it && (
              <span>
                Season {it.ParentIndexNumber}, Ep. {it.IndexNumber} {it.Name}
              </span>
            )}
          </div>
          <div className="pvp__icons">
            {hasLang && btn('Subtitles and Audio', <ISubsBubble />, () => flip('pv-lang'), menu === 'pv-lang' ? 'pbtn--on' : '')}
            {settingsBtn()}
            <div className="volume pvp__vol">
              {volBar}
              {muteBtn}
            </div>
            {airplayBtn}
            {fullBtn()}
            {btn('Close', <IClose />, leave)}
          </div>
        </div>
        <div className="player__mid pvp__mid">
          {back10()}
          {playBtn()}
          {fwd10()}
        </div>
        <div className="player__bottom pvp">
          {seekBar}
          <div className="controls pvp__controls">
            <div className="controls__spacer" />
            {ends && <span className="controls__ends">Ends at {ends}</span>}
            {upNext && (
              <button className="pvp__nextep" onClick={goNext}>
                {nextLabel} <INextEp />
              </button>
            )}
          </div>
        </div>
      </>
    );
  } else if (skin === 'disney') {
    skinUi = (
      <>
        <div className="player__top dsp__top">
          {btn('Back', <IBack />, leave, 'dsp__back')}
          <div className="dsp__title">
            <b>{showName}</b>
            {isEp && it && (
              <span>
                S{it.ParentIndexNumber}:E{it.IndexNumber} {it.Name}
              </span>
            )}
          </div>
          <div className="controls__spacer" />
          {airplayBtn}
          {hasLang && btn('Audio & Subtitles', <ISubsBubble />, () => flip('ds-lang'), menu === 'ds-lang' ? 'pbtn--on' : '')}
          {settingsBtn()}
          {fullBtn()}
        </div>
        <div className="player__mid dsp__mid">
          {back10()}
          {playBtn()}
          {fwd10()}
        </div>
        <div className="player__bottom dsp">
          <div className="controls dsp__controls">
            <div className="volume dsp__vol">
              {muteBtn}
              {volBar}
            </div>
            <div className="controls__spacer" />
            {upNext && (
              <button className="dsp__nextep" onClick={goNext}>
                <INextEp /> {nextLabel}
              </button>
            )}
          </div>
          {seekBar}
        </div>
      </>
    );
  }

  const panels = menu && PANELS.has(menu) && (
    <div className={`ppanel ppanel--${menu}`} onMouseMove={(e) => e.stopPropagation()}>
      {(menu === 'nf-lang' || menu === 'ds-lang') && (
        <div className="lang">
          {audios.length > 0 && LangCol({ title: 'Audio', kind: 'audio' })}
          {LangCol({ title: 'Subtitles', kind: 'subs' })}
        </div>
      )}
      {menu === 'pv-lang' && (
        <div className="lang">
          {LangCol({ title: 'Subtitles', kind: 'subs' })}
          {audios.length > 0 && LangCol({ title: 'Audio Options', kind: 'audio' })}
          {SubStyleCol()}
        </div>
      )}
      {menu === 'nf-speed' && (
        <>
          <h3>Playback Speed</h3>
          <div className="nfspeed">
            {[0.5, 0.75, 1, 1.25, 1.5].map((x) => (
              <button key={x} className={speed === x ? 'on' : ''} onClick={() => setSpeed(x)}>
                <i />
                <span>{x === 1 ? '1x (Normal)' : `${x}x`}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {menu === 'ap-speed' &&
        [2, 1.5, 1.25, 1, 0.75, 0.5].map((x) => (
          <button key={x} className={`lang__opt ${speed === x ? 'on' : ''}`} onClick={() => (setSpeed(x), setMenu(null))}>
            {x === 1 ? 'Normal' : `${x}x`}
          </button>
        ))}
      {menu === 'episodes' && EpisodeList()}
    </div>
  );

  // ---------- touch: tap shows/hides the controls, double-tap the sides to jump 10 s ----------
  const lastTouch = useRef(0);
  const tapState = useRef({ at: 0, side: '' as '' | 'l' | 'r', timer: 0 });
  const [ripple, setRipple] = useState<{ side: 'l' | 'r'; secs: number; key: number } | null>(null);
  const rippleTimer = useRef(0);
  const onTouchTap = (e: PointerEvent, v: HTMLVideoElement) => {
    const now = performance.now();
    lastTouch.current = now;
    const r = v.getBoundingClientRect();
    const f = (e.clientX - r.left) / r.width;
    const side: '' | 'l' | 'r' = f < 0.36 ? 'l' : f > 0.64 ? 'r' : '';
    const t = tapState.current;
    window.clearTimeout(t.timer);
    if (side && t.side === side && now - t.at < 320) {
      // double (or triple...) tap on a side: jump and stack the amount
      seek(side === 'l' ? -10 : 10);
      setRipple((p) => ({ side, secs: p && p.side === side ? p.secs + 10 : 10, key: now }));
      window.clearTimeout(rippleTimer.current);
      rippleTimer.current = window.setTimeout(() => setRipple(null), 700);
      t.at = now;
      return;
    }
    t.at = now;
    t.side = side;
    const toggleUi = () => {
      if (menu) return setMenu(null);
      if (ui && !paused) {
        window.clearTimeout(hideTimer.current);
        setUi(false);
      } else poke();
    };
    // wait a moment on the sides in case a second tap follows; the center reacts at once
    if (side) t.timer = window.setTimeout(toggleUi, 260);
    else toggleUi();
  };



  return (
    <div className={`player player--${skin} player--subs-${subSize} ${ui || paused || menu ? 'player--ui' : ''} ${chatOpen ? 'player--party' : ''}`} data-player-root onMouseMove={poke} onTouchStart={(e) => e.target !== video.current && poke()}>
      <PlayerVideo
        video={video}
        fit={aspect}
        on={{
          pointerup: (e, v) => e.pointerType === 'touch' && onTouchTap(e, v),
          // stop the browser's follow-up click, which would land on the controls that this tap just revealed
          touchend: (e) => e.cancelable && e.preventDefault(),
          click: () => {
            if (lastTouch.current && performance.now() - lastTouch.current < 800) return; // handled by onTouchTap
            if (menu) setMenu(null);
            else toggle();
          },
          dblclick: () => !(lastTouch.current && performance.now() - lastTouch.current < 800) && fullscreen(),
          play: () => {
            setPaused(false);
            poke();
            const r = report({ IsPaused: false });
            if (r) reportProgress(r);
          },
          pause: () => {
            setPaused(true);
            setUi(true);
            const r = report({ IsPaused: true });
            if (r) reportProgress(r);
          },
          loadeddata: (_, v) => {
            if (v.getAttribute('poster')) v.removeAttribute('poster');
            if (v.paused) setStarted(true);
          },
          seeking: () => (abr.current.seekAt = performance.now()),
          waiting: () => {
            if (ignoringStalls() || quality !== undefined) return;
            const a = abr.current;
            a.stallAt = performance.now();
            window.clearTimeout(a.timer);
            // one long stall (2.5s) is enough to step down
            a.timer = window.setTimeout(() => video.current && !video.current.paused && video.current.readyState < 3 && stepDown(), 2500);
          },
          playing: (_, v) => {
            setStarted(true);
            if (v.webkitCurrentPlaybackTargetIsWireless) tv.current.settled = wireless.current;
            if (v.getAttribute('poster')) v.removeAttribute('poster');
            const a = abr.current;
            window.clearTimeout(a.timer);
            if (!a.stallAt) return;
            const len = performance.now() - a.stallAt;
            a.stallAt = 0;
            if (len < 300) return;
            const now = performance.now();
            a.stalls = [...a.stalls.filter((t) => now - t < 60_000), now];
            // or two shorter stalls within a minute
            if (a.stalls.length >= 2) stepDown();
          },
          timeupdate: (_, v) => {
            // while a stream loads its clock reads 0, which must not be shown or saved as the position
            if (v.readyState >= 2 && !v.seeking) {
              const at = Math.max(0, movieTime(v));
              pos.current = Math.round(at * TICKS_PER_SEC);
              setTime(at);
            }
            if (v.buffered.length) setBuffered(v.buffered.end(v.buffered.length - 1));
          },
          durationchange: (_, v) => isFinite(v.duration) && setDur(v.duration),
          ended: () => {
            if (repeat && !party.active) return;
            party.atEnd(() => {
              if (queued && party.ended()) return;
              if (upNext) goTo(upNext.Id);
              else if (party.ended()) setChat(true); // stay to talk about it
              else leave();
            });
          },
          error: (_, v) => {
            if (hls.current || !v.getAttribute('src')) return; // hls.js handles its own, and emptying the player is not an error
            // the browser said it plays this kind of file but can't: let the server convert it
            const cantDecode = (v.error?.code ?? 0) >= 3; // MEDIA_ERR_DECODE or MEDIA_ERR_SRC_NOT_SUPPORTED
            if (!wireless.current && cantDecode && plan.current?.playMethod === 'DirectPlay' && markUnplayable(id)) return reloadHere({ autoplay: true });
            setError(wireless.current ? 'The TV could not play this video.' : 'This file could not be played here.');
          },
        }}
      />
      {!started && !error && <PlayerLoader item={it} />}
      {party.active && <PartyOverlay player={party} chat={!chatOpen} />}
      {party.active && !chatOpen && <VoiceTalkers />}
      {party.active && <CamFloats panel={chatOpen} />}
      {party.blocked && (
        <button className="btn btn--grad ptap" onClick={party.unblock}>
          <IPlay /> Tap to join in
        </button>
      )}
      <Captions video={video} index={subIdx} rev={ready} quiet={subsOff} />
      {started && !ready && !error && !airplayOn && <Spinner full />}
      {error && (
        <div className="player__error">
          <p>{error}</p>
          <button className="btn" onClick={() => reloadHere({ autoplay: true })}>
            Retry
          </button>
        </div>
      )}

      {skin === 'vig' ? (
        <>
      <div className="player__top">
        <button className="pbtn" onClick={leave} aria-label="Back">
          <IBack />
        </button>
        <div className="player__title">{title}</div>
        <div className="controls__spacer" />
        {airplayBtn}
      </div>

      <div className="player__bottom">
        <SeekBar
          time={time}
          total={totalDur}
          buffered={buffered}
          chapters={chapters}
          item={it}
          sourceId={plan.current?.source.Id}
          onSeek={seekTo}
          onActivity={poke}
        />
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
          <button className={`pbtn ${subsShown ? 'pbtn--on' : ''}`} onClick={() => setMenu(menu === 'subs' ? null : 'subs')} aria-label="Subtitles" title="Subtitles">
            <ICC />
          </button>
          {audios.length > 1 && (
            <button className="pbtn" onClick={() => setMenu(menu === 'audio' ? null : 'audio')} aria-label="Audio track" title="Audio track">
              <IAudio />
            </button>
          )}
          <div className="volume">
            <button className="pbtn" onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Unmute' : 'Mute'}>
              <IVol level={volLevel} />
            </button>
            {volBar}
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
            <IFull on={isFull} />
          </button>
        </div>
      </div>

        </>
      ) : (
        skinUi
      )}

      {showNext && (
        <button className="btn btn--grad player__next" onClick={goNext}>
          Next: {queued ? titleOf(upNext) : `${episodeLabel(upNext)} ${upNext.Name}`}
        </button>
      )}

      {(skin === 'vig' || skin === 'netflix') && (
        <div className="player__mid player__mid--touch">
          {back10()}
          {playBtn()}
          {fwd10()}
        </div>
      )}
      {ripple && (
        <div key={ripple.key} className={`tapseek tapseek--${ripple.side}`} aria-hidden>
          <span>{ripple.side === 'l' ? '‹‹' : '››'}</span>
          {ripple.secs} seconds
        </div>
      )}
      {toast && <div className="player__toast">{toast}</div>}
      {seg && !menu && SKIP_LABEL[seg.type] && (
        <button
          className={`skipbtn ${ui || paused ? 'skipbtn--up' : ''}`}
          onClick={() => (skipToNext ? goNext() : seekTo(seg.end))}
        >
          {skipToNext ? nextLabel : SKIP_LABEL[seg.type]}
          <INextEp />
        </button>
      )}
      {panels}
      {menu && !PANELS.has(menu) && (
        <div className={`pmenu ${menu === 'tv' || menu === 'party' ? 'pmenu--tv' : ''}`} onMouseMove={(e) => e.stopPropagation()}>
          {menu === 'settings' && (
            <>
              <button className="pm__row" onClick={() => setMenu('subs')}>
                <span>Subtitles</span>
                <span className="pm__val">{subsOff ? 'Off' : (languageName(subs.find((x) => x.Index === subIdx)?.Language) || 'On')}</span>
              </button>
              {audios.length > 1 && (
                <button className="pm__row" onClick={() => setMenu('audio')}>
                  <span>Audio</span>
                  <span className="pm__val">{languageName(audios.find((x) => x.Index === audioIdx)?.Language)}</span>
                </button>
              )}
              <button className="pm__row" onClick={() => setMenu('aspect')}>
                <span>Aspect Ratio</span>
                <span className="pm__val">{ASPECTS[aspect]}</span>
              </button>
              <button className="pm__row" onClick={() => setMenu('speed')}>
                <span>Playback Speed</span>
                <span className="pm__val">{speed}x</span>
              </button>
              {(canBoost() || hasKeys) && (
                <button className="pm__row" onClick={() => setMenu('boost')}>
                  <span>Volume Boost</span>
                  <span className="pm__val">{boostLabel(boost)}</span>
                </button>
              )}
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
              {hasKeys && (
                <button className="pm__row" onClick={() => setMenu('keys')}>
                  <span>Keyboard Shortcuts</span>
                  <span className="pm__val">?</span>
                </button>
              )}
            </>
          )}
          {menu !== 'settings' && menu !== 'subs' && menu !== 'audio' && menu !== 'tv' && menu !== 'party' && (
            <button className="pm__back" onClick={() => setMenu('settings')}>
              <IBack /> Back
            </button>
          )}
          {menu === 'party' && (
            <>
              <h3>Watch party</h3>
              {party.party.status === 'off' ? (
                <>
                  <p className="pm__none">Watch this in step with friends, wherever they are, with chat and reactions.</p>
                  <button className="pm__opt" onClick={startParty}>
                    Start a party from here
                  </button>
                  <button className="pm__opt" onClick={() => nav('/party')}>
                    Join with a code
                  </button>
                </>
              ) : (
                <>
                  <p className="pm__none">{party.party.state.item ? 'Your party is watching something else.' : "Your party hasn't picked anything yet."}</p>
                  <button className="pm__opt" onClick={() => nav(party.party.state.item ? `/play/${party.party.state.item}` : '/party', { replace: true })}>
                    Back to the party
                  </button>
                  <button className="pm__opt" onClick={() => (setMenu(null), control({ t: 'item', item: id, from: party.party.state.item, pos: pos.current / TICKS_PER_SEC }))}>
                    Play this for everyone
                  </button>
                </>
              )}
            </>
          )}
          {menu === 'tv' && (
            <TvPicker
              itemId={id}
              ticks={() => report()?.PositionTicks ?? startTicks}
              onSent={(t) => {
                // leave the player, so this browser stops saving its own (older) position over the TV's
                showMessage(undefined, `Playing on ${t.DeviceName}`, 5000);
                leave();
              }}
            />
          )}
          {menu === 'aspect' &&
            (Object.keys(ASPECTS) as (keyof typeof ASPECTS)[]).map((a) => (
              <button className={`pm__opt ${(aspect === a) ? 'on' : ''}`} key={a} onClick={() => (setAspect(a), setMenu(null))}>
                {ASPECTS[a]}
              </button>
            ))}
          {menu === 'speed' &&
            SPEEDS.map((s) => (
              <button className={`pm__opt ${(speed === s) ? 'on' : ''}`} key={s} onClick={() => (setSpeed(s), setMenu(null))}>
                {s}x
              </button>
            ))}
          {menu === 'boost' && (
            <>
              <p className="pm__none">
                {canBoost()
                  ? 'For when a FaceTime or other call turns the movie down. Only changes it for you.'
                  : "Safari can't play a movie louder than 100%. Open Vigfin in Firefox or Chrome to use this."}
              </p>
              {canBoost() &&
                BOOSTS.map((b) => (
                  <button className={`pm__opt ${boost === b ? 'on' : ''}`} key={b} onClick={() => chooseBoost(b)}>
                    {boostLabel(b)}
                  </button>
                ))}
            </>
          )}
          {menu === 'quality' &&
            [{ label: `Auto (now ${autoNow})`, bps: undefined as number | undefined }, ...LADDER].map((q) => (
              <button className={`pm__opt ${(quality === q.bps) ? 'on' : ''}`} key={q.label} onClick={() => chooseQuality(q.bps)}>
                {q.label}
              </button>
            ))}
          {menu === 'repeat' && (
            <>
              <button className={`pm__opt ${(!repeat) ? 'on' : ''}`} onClick={() => (setRepeat(false), setMenu(null))}>
                None
              </button>
              <button className={`pm__opt ${(repeat) ? 'on' : ''}`} onClick={() => (setRepeat(true), setMenu(null))}>
                Repeat one
              </button>
            </>
          )}
          {menu === 'keys' && (
            <div className="pm__info pm__keys">
              {[...SHORTCUTS, ...(voice.status === 'on' ? [['V', voice.ptt ? 'Hold to talk to the party' : 'Mute or unmute your microphone']] : [])].map(([k, what]) => (
                <div key={k}>
                  <span>{what}</span>
                  <kbd>{k}</kbd>
                </div>
              ))}
            </div>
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
              {method === 'Transcode' && transcodeWhy && <div><span>Why re-encoding</span><b title={transcodeWhy}>{transcodeWhy}</b></div>}
              <div><span>Connection</span><b>{netBps ? speedLabel(netBps) : <button className="pm__link" onClick={() => plan.current && measureNetwork(id, plan.current.source.Id).then((b) => b && setNetBps(b))}>Measure</button>}</b></div>
              <div><span>Trickplay</span><b>{trickplayStatus.text}</b></div>
            </div>
          )}
          {menu === 'subs' && (
            <>
              <h3>Subtitles</h3>
              {!subs.length && <p className="pm__none">This file has no subtitles.</p>}
              <button className={`pm__opt ${subsOff ? 'on' : ''}`} onClick={() => chooseSub(-1)}>
                Off
              </button>
              {subs.map((s) => (
                <button className={`pm__opt ${(subIdx === s.Index) ? 'on' : ''}`} key={s.Index} onClick={() => chooseSub(s.Index)}>
                  {trackLabel(s, streams)}
                </button>
              ))}
            </>
          )}
          {menu === 'audio' && (
            <>
              <h3>Audio</h3>
              {audios.map((s) => (
                <button className={`pm__opt ${(audioIdx === s.Index) ? 'on' : ''}`} key={s.Index} onClick={() => chooseAudio(s.Index)}>
                  {trackLabel(s, streams)}
                </button>
              ))}
            </>
          )}
        </div>
      )}
      {chatOpen && <PartyPanel party={party.party} onClose={() => setChat(false)} movie={{ volume: muted ? 0 : volume, set: (x) => (setVolume(x), setMuted(false)) }} />}
    </div>
  );
}
