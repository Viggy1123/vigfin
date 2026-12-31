import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, episodeLabel, JF, TICKS_PER_SEC, type MediaStream } from '../../api/jellyfin';
import { getPlayback, measureNetwork, reportProgress, reportStart, reportStopped, stopEncoding, type PlaybackPlan } from '../../api/playback';
import { Captions } from '../../components/Captions';
import { firstRequest, isBurned, listedSubs, offTrack, rememberSub, startingSub, subsAreOff } from '../../lib/subtitles';
import { PartyOverlay } from '../../components/PartyOverlay';
import { INextEp, IParty, IPause, IPlay } from '../../components/Icons';
import { fmt, Thumb, useTrickplay } from '../../components/SeekBar';
import { autoCap, capForNetwork, LADDER, ORIGINAL, rememberCap, shortLabel, stepBelow } from '../../lib/autoQuality';
import { trackLabel } from '../../lib/tracks';
import { refreshUserData } from '../../lib/refresh';
import { markUnplayable } from '../../api/playback';
import { setRemotePlayer } from '../../lib/remote';
import { ensureFocus, focusEl } from '../focus';
import { createParty, endParty, isHost, leaveParty, send } from '../../lib/party';
import { clockFor, movieTime } from '../../lib/movieClock';
import { usePartyPlayer } from '../../lib/usePartyPlayer';
import { clockTime, useItem } from '../../lib/partyPlan';
import { REACTIONS } from '../../../party/protocol';
import { useBack, useKeys } from '../keys';
import { keepScreenOn, nativeHls } from '../platform';
import { attachStream } from '../stream';
import { clock, Menu, type MenuOption } from '../ui';

const SKIP: Record<string, string> = { Intro: 'Skip Intro', Recap: 'Skip Recap', Preview: 'Skip Preview', Commercial: 'Skip Ad', Outro: 'Skip Credits' };
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export default function Player() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const back = useBack();
  const qc = useQueryClient();
  const video = useRef<HTMLVideoElement>(null);
  const plan = useRef<PlaybackPlan | null>(null);
  const detach = useRef<() => void>(() => {});
  const gen = useRef(0);
  const pos = useRef(Number(params.get('t') ?? 0) / TICKS_PER_SEC); // last real position, survives reloads of the stream
  const [time, setTime] = useState(pos.current);
  const [dur, setDur] = useState(0);
  const [paused, setPaused] = useState(false);
  const isPaused = useRef(paused);
  isPaused.current = paused;
  const [busy, setBusy] = useState(true);
  const [err, setErr] = useState('');
  const [ui, setUi] = useState(true);
  const [toast, setToast] = useState('');
  const [menu, setMenu] = useState<null | 'subs' | 'audio' | 'quality' | 'speed' | 'episodes' | 'party' | 'react'>(null);
  const [streams, setStreams] = useState<MediaStream[]>([]);
  const [audio, setAudio] = useState<number>();
  const [sub, setSub] = useState(-1);
  const [speed, setSpeed] = useState(1);
  const [quality, setQuality] = useState<number | undefined>(() => Number(localStorage.getItem('vigfin.quality')) || undefined);
  const [scrub, setScrub] = useState<number | null>(null);
  const scrubRef = useRef<{ t: number; n: number; timer: number } | null>(null);
  const hide = useRef(0);
  const cur = useRef({ audio, sub, quality, menu });
  cur.current = { audio, sub, quality, menu };

  const party = usePartyPlayer(video, id, {
    canNudge: () => !nativeHls,
    background: false,
    onRate: (r) => {
      setSpeed(r);
      if (video.current) video.current.playbackRate = r;
    },
  });
  const { seek: partySeek, loadAt: partyLoadAt } = party;
  const goTo = (to: string) => void (party.next(to) || nav(`/play/${to}`, { replace: true }));

  const item = useQuery({ queryKey: ['item', id], queryFn: () => api.item(id) });
  const it = item.data;
  const isEp = it?.Type === 'Episode';
  const eps = useQuery({
    queryKey: ['episodes', it?.SeriesId, it?.SeasonId],
    queryFn: () => api.episodes(it!.SeriesId!, it!.SeasonId!),
    enabled: isEp && !!it?.SeriesId && !!it?.SeasonId,
    staleTime: 300_000,
  });
  const list = eps.data?.Items ?? [];
  const at = list.findIndex((e) => e.Id === id);
  // last of the season: carry on with the next one
  const after = useQuery({
    queryKey: ['episodes', 'after', id],
    queryFn: () => api.episodeAfter(it!.SeriesId!, id),
    enabled: isEp && !!it?.SeriesId && eps.isFetched && at === list.length - 1,
    staleTime: 300_000,
  });
  // what the party picked goes before the next episode
  const queued = party.active ? party.party.queue[0] : undefined;
  const queuedItem = useItem(queued?.item).data;
  const upNext = queued ? queuedItem : ((at >= 0 ? list[at + 1] : undefined) ?? after.data ?? undefined);
  const toNext = () => (queued ? void party.skip(queued.id) : upNext && goTo(upNext.Id));
  const segs = useQuery({ queryKey: ['segments', id], queryFn: () => api.segments(id), staleTime: Infinity });
  const seg = segs.data?.find((x) => time >= x.start && time < x.end - 0.5 && SKIP[x.type]);
  const goNext = !!upNext && (seg?.type === 'Outro' || (!seg && dur > 60 && time > dur - 45));
  const total = dur || (it?.RunTimeTicks ?? 0) / TICKS_PER_SEC;
  const tp = useTrickplay(it, plan.current?.source.Id);

  const say = useCallback((m: string) => {
    setToast(m);
    window.setTimeout(() => setToast((x) => (x === m ? '' : x)), 5000);
  }, []);

  const report = useCallback(() => {
    // no video.current here: React has already cleared it when the page closes and the last report goes out
    const p = plan.current;
    if (!p) return null;
    return {
      ItemId: id,
      MediaSourceId: p.source.Id,
      PlaySessionId: p.playSessionId,
      PositionTicks: Math.round(pos.current * TICKS_PER_SEC),
      IsPaused: isPaused.current,
      PlayMethod: p.playMethod,
      AudioStreamIndex: cur.current.audio,
      SubtitleStreamIndex: cur.current.sub,
    };
  }, [id]);

  const net = useRef({ loadedAt: 0, seekAt: 0, cap: 0, stallTimer: 0, stalls: [] as number[], probing: false });

  // the TV said it plays this kind of file but can't: let the server convert it, once
  const failed = (m: string) => {
    if (plan.current?.playMethod === 'DirectPlay' && markUnplayable(id)) load({ audio: cur.current.audio, sub: cur.current.sub });
    else setErr(m);
  };
  const load = useCallback(
    async (o: { audio?: number; sub?: number; cap?: number } = {}) => {
      const v = video.current;
      if (!v) return;
      const me = ++gen.current;
      const joinAt = partyLoadAt(); // in a watch party: open it where the others are
      if (joinAt != null) pos.current = joinAt / TICKS_PER_SEC;
      const from = pos.current;
      const cap = o.cap ?? cur.current.quality ?? autoCap();
      setBusy(true);
      setErr('');
      const prev = plan.current;
      try {
        const ask = (subtitleIndex?: number) => getPlayback(id, { startTicks: Math.round(from * TICKS_PER_SEC), audioIndex: o.audio, subtitleIndex, maxBitrate: cap });
        let p = await ask(o.sub ?? firstRequest());
        const start = o.sub ?? startingSub(p.source.MediaStreams, p.source.DefaultSubtitleStreamIndex);
        // the server was about to draw a different track into the picture: ask again without it
        if (o.sub === undefined && start !== p.source.DefaultSubtitleStreamIndex && isBurned(p.source.DefaultSubtitleStreamIndex, p.source.MediaStreams)) p = await ask(start);
        if (me !== gen.current) {
          if (p.playMethod === 'Transcode') stopEncoding(p.playSessionId);
          return;
        }
        detach.current();
        if (prev?.playMethod === 'Transcode') stopEncoding(prev.playSessionId);
        plan.current = p;
        net.current.loadedAt = performance.now();
        net.current.cap = cap;
        net.current.stalls = [];
        const all = p.source.MediaStreams ?? [];
        setStreams(all);
        if (o.audio === undefined) setAudio(p.source.DefaultAudioStreamIndex);
        if (o.sub === undefined) setSub(start);
        v.querySelectorAll('track').forEach((t) => t.remove());
        for (const s of all) {
          if (s.Type !== 'Subtitle' || s.DeliveryMethod !== 'External' || !s.DeliveryUrl) continue;
          const t = document.createElement('track');
          t.kind = 'subtitles';
          t.label = trackLabel(s);
          t.srclang = s.Language ?? 'und';
          t.dataset.src = s.DeliveryUrl.startsWith('http') ? s.DeliveryUrl : `${JF}${s.DeliveryUrl}`; // Captions fetches it when chosen
          t.dataset.index = String(s.Index);
          v.appendChild(t);
        }
        detach.current = attachStream(v, { url: p.url, isHls: p.isHls, startAt: from, onError: (m) => me === gen.current && failed(m) });
        const r = report();
        if (r) reportStart(r);
      } catch (e) {
        if (me === gen.current) setErr(e instanceof Error ? e.message : 'Playback failed');
      }
    },
    [id, report, partyLoadAt],
  );

  useEffect(() => {
    load();
    keepScreenOn(true);
    const v = video.current;
    const tick = window.setInterval(() => {
      const r = report();
      if (r) reportProgress(r);
    }, 10_000);
    const stop = () => {
      const r = report();
      const saved = r && reportStopped(r);
      if (plan.current?.playMethod === 'Transcode') stopEncoding(plan.current.playSessionId);
      plan.current = null;
      return saved;
    };
    // Home button or input switch: pause, so it does not keep playing behind another app
    const hidden = () => document.hidden && v?.pause();
    document.addEventListener('visibilitychange', hidden);
    addEventListener('pagehide', stop);
    const n = net.current;
    return () => {
      gen.current++;
      window.clearInterval(tick);
      window.clearTimeout(hide.current);
      window.clearTimeout(n.stallTimer);
      window.clearTimeout(scrubRef.current?.timer);
      document.removeEventListener('visibilitychange', hidden);
      removeEventListener('pagehide', stop);
      const saved = stop();
      detach.current();
      keepScreenOn(false);
      // refresh once the server has the final position, or Continue Watching would show the old one
      Promise.resolve(saved).then(() => {
        refreshUserData(qc);
      });
    };
  }, [load, report, qc]);

  const poke = useCallback(() => {
    setUi(true);
    window.clearTimeout(hide.current);
    hide.current = window.setTimeout(() => !cur.current.menu && !video.current?.paused && !scrubRef.current && setUi(false), 4000);
  }, []);
  useEffect(() => {
    if (!menu) poke();
  }, [menu, poke]);
  const show = ui || paused || !!menu || scrub !== null;
  // the skip button takes focus while nothing else is on screen, so OK skips
  const skipping = !!seg || goNext;
  useEffect(() => {
    if (menu) return;
    if (!show && skipping) focusEl(document.querySelector<HTMLElement>('.skip')!);
    else if (!show) (document.activeElement as HTMLElement | null)?.blur();
  }, [show, skipping, menu]);

  const seekTo = useCallback((t: number) => {
    const v = video.current;
    if (!v) return;
    const to = Math.max(0, Math.min(t, (v.duration || Infinity) - 1));
    net.current.seekAt = performance.now();
    if (!partySeek(to)) v.currentTime = clockFor(v, to);
    pos.current = to;
    setTime(to);
  }, [partySeek]);
  const commit = () => {
    const s = scrubRef.current;
    if (!s) return;
    window.clearTimeout(s.timer);
    scrubRef.current = null;
    setScrub(null);
    seekTo(s.t);
    poke();
  };
  /** Each press moves the marker; holding speeds up. The video only jumps once you stop pressing. */
  const nudge = (d: number, repeat: boolean) => {
    const s = scrubRef.current ?? { t: pos.current, n: 0, timer: 0 };
    s.n = repeat ? s.n + 1 : 0;
    s.t = Math.max(0, Math.min(total || Infinity, s.t + d * (s.n > 25 ? 60 : s.n > 8 ? 30 : 10)));
    window.clearTimeout(s.timer);
    s.timer = window.setTimeout(commit, 800);
    scrubRef.current = s;
    setScrub(s.t);
    setUi(true);
  };
  const toggle = (to?: 'play' | 'pause') => {
    const v = video.current;
    if (!v) return;
    if (to === 'play' ? party.play() : to === 'pause' ? party.pause() : party.toggle()) return poke();
    if (to === 'play' || (!to && v.paused)) v.play().catch(() => {});
    else v.pause();
    poke();
  };
  const skip = () => {
    if (goNext) toNext();
    else if (seg) seekTo(seg.end);
  };

  useKeys((a, e) => {
    if (menu) return false; // the menu handles its own keys
    if (!a) return false;
    if (a === 'stop') return back(), true;
    if (a === 'play' || a === 'pause') return toggle(a), true;
    if (a === 'playpause') return toggle(), true;
    if (a === 'rewind' || a === 'forward') return nudge(a === 'forward' ? 3 : -3, e.repeat), true;
    if (a === 'chup' || a === 'chdown') return true;
    if (a === 'back') {
      if (scrubRef.current) {
        window.clearTimeout(scrubRef.current.timer);
        scrubRef.current = null;
        setScrub(null);
        poke();
      } else if (show && !paused && !err && time > 1) setUi(false);
      else back();
      return true;
    }
    if (err) {
      if (a === 'ok') load({ audio, sub });
      return true;
    }
    const focused = document.activeElement;
    const onBar = !focused || focused === document.body || focused.classList.contains('seekbar') || (!show && focused.classList.contains('skip'));
    if (onBar && (a === 'left' || a === 'right')) return nudge(a === 'right' ? 1 : -1, e.repeat), true;
    if (a === 'ok' && scrubRef.current) return commit(), true;
    if (a === 'ok' && !show && skipping) return skip(), true;
    if (a === 'ok' && onBar) {
      if (!e.repeat) toggle();
      return true;
    }
    if (!show || (a !== 'ok' && ensureFocus())) return poke(), focusEl(document.querySelector<HTMLElement>('.osd [data-autofocus]')!), true;
    poke();
    return false;
  });

  // commands from the Jellyfin dashboard and other Jellyfin apps
  const remote = useRef<Parameters<typeof setRemotePlayer>[0]>(null);
  remote.current = (c) => {
    if (c.type !== 'playstate') return;
    if (c.command === 'PlayPause') toggle();
    else if (c.command === 'Pause') toggle('pause');
    else if (c.command === 'Unpause') toggle('play');
    else if (c.command === 'Stop') back();
    else if (c.command === 'Seek' && c.seekTicks !== undefined) seekTo(c.seekTicks / TICKS_PER_SEC);
    else if (c.command === 'NextTrack') toNext();
  };
  useEffect(() => {
    setRemotePlayer((c) => remote.current?.(c));
    return () => setRemotePlayer(null);
  }, []);

  /** Auto quality: when playback stalls, measure the connection and lower the bitrate only if the connection is the problem. */
  const stalled = async () => {
    const n = net.current;
    const p = plan.current;
    if (cur.current.quality !== undefined || !p || n.probing) return;
    n.probing = true;
    const bps = await measureNetwork(id, p.source.Id);
    n.probing = false;
    if (plan.current !== p) return;
    const src = p.source.Bitrate ?? n.cap;
    const actual = p.playMethod === 'Transcode' ? Math.min(n.cap, src) : src;
    let cap: number | undefined;
    if (bps && bps > actual * 1.5) {
      // connection is fine, so the server is what is slow: stop asking it to re-encode if the original fits
      if (p.playMethod === 'Transcode' && n.cap < ORIGINAL && bps > src * 1.3) cap = ORIGINAL;
    } else cap = bps ? capForNetwork(bps) : stepBelow(actual);
    if (!cap || (cap !== ORIGINAL && cap >= actual * 0.97)) return;
    rememberCap(cap);
    say(`Buffering, so quality is now ${shortLabel(cap)}`);
    load({ audio: cur.current.audio, sub: cur.current.sub, cap });
  };

  const subs = listedSubs(streams);
  const subsOff = subsAreOff(sub, streams);
  const audios = streams.filter((s) => s.Type === 'Audio');
  const pickSub = (picked: number) => {
    setMenu(null);
    const n = picked === -1 ? offTrack(streams) : picked;
    if (n === sub) return;
    rememberSub(n, streams);
    const server = isBurned(n, streams) || isBurned(sub, streams);
    setSub(n);
    if (server) load({ audio, sub: n }); // picture subtitles are drawn into the video by the server
  };
  const options: Record<NonNullable<typeof menu>, () => { title: string; options: MenuOption[] }> = {
    subs: () => ({ title: 'Subtitles', options: [{ label: 'Off', on: subsOff, pick: () => pickSub(-1) }, ...subs.map((s) => ({ label: trackLabel(s, streams), on: s.Index === sub, pick: () => pickSub(s.Index) }))] }),
    audio: () => ({
      title: 'Audio',
      options: audios.map((s) => ({
        label: trackLabel(s, streams),
        on: s.Index === audio,
        pick: () => {
          setMenu(null);
          if (s.Index === audio) return;
          setAudio(s.Index);
          load({ audio: s.Index, sub });
        },
      })),
    }),
    quality: () => ({
      title: 'Quality',
      options: [{ label: 'Auto', bps: undefined as number | undefined }, ...LADDER.slice(0, 12)].map((q) => ({
        label: q.label,
        on: q.bps === quality,
        pick: () => {
          setMenu(null);
          setQuality(q.bps);
          if (q.bps) localStorage.setItem('vigfin.quality', String(q.bps));
          else localStorage.removeItem('vigfin.quality');
          load({ audio, sub, cap: q.bps ?? autoCap() });
        },
      })),
    }),
    speed: () => ({
      title: 'Speed',
      options: SPEEDS.map((s) => ({
        label: s === 1 ? 'Normal' : `${s}x`,
        on: s === speed,
        pick: () => {
          setMenu(null);
          if (party.rate(s)) return;
          setSpeed(s);
          if (video.current) video.current.playbackRate = s;
        },
      })),
    }),
    react: () => ({ title: 'React', options: REACTIONS.map((e) => ({ label: e, pick: () => (setMenu(null), send({ t: 'react', e })) })) }),
    party: () => ({
      title: party.active ? `Party code ${code}` : 'Watch party',
      options: party.active
        ? [
            { label: 'Send a reaction', pick: () => setMenu('react') },
            { label: 'Leave party', pick: () => (setMenu(null), leaveParty()) },
            ...(isHost(party.party) ? [{ label: 'End for everyone', pick: () => (setMenu(null), endParty()) }] : []),
          ]
        : [
            { label: 'Start a party from here', pick: startParty },
            { label: 'Join with a code', pick: () => nav('/party') },
          ],
    }),
    episodes: () => ({
      title: it?.ParentIndexNumber !== undefined ? `Season ${it.ParentIndexNumber}` : 'Episodes',
      options: list.map((e) => ({ label: `${e.IndexNumber ?? ''}. ${e.Name}`, on: e.Id === id, pick: () => (e.Id === id ? setMenu(null) : goTo(e.Id)) })),
    }),
  };
  const code = party.party.info.code;
  const startParty = () => {
    setMenu(null);
    video.current?.pause();
    createParty(id, pos.current).catch((e: Error) => say(e.message || "The watch party couldn't start."));
  };
  const shown = scrub ?? time;
  const pct = total ? Math.min(1, shown / total) : 0;
  const open = menu && options[menu]();
  return (
    <div className="player">
      <video
        ref={video}
        playsInline
        crossOrigin="anonymous"
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          // before the resume point is reached the clock reads 0, which must not be saved as progress
          if (v.seeking || v.readyState < 2) return;
          pos.current = Math.max(0, movieTime(v));
          setTime(pos.current);
        }}
        onDurationChange={(e) => isFinite(e.currentTarget.duration) && setDur(e.currentTarget.duration)}
        onPlay={(e) => {
          setPaused(false);
          e.currentTarget.playbackRate = speed;
          poke();
        }}
        onPause={() => {
          setPaused(true);
          const r = report();
          if (r) reportProgress({ ...r, IsPaused: true });
        }}
        onWaiting={() => {
          setBusy(true);
          const n = net.current;
          const now = performance.now();
          if (now - n.loadedAt < 6000 || now - n.seekAt < 4000) return;
          n.stalls = [...n.stalls.filter((t) => now - t < 60_000), now];
          window.clearTimeout(n.stallTimer);
          if (n.stalls.length >= 2) stalled();
          else n.stallTimer = window.setTimeout(stalled, 2500);
        }}
        onPlaying={() => {
          setBusy(false);
          window.clearTimeout(net.current.stallTimer);
        }}
        onSeeked={() => setBusy(false)}
        onCanPlay={(e) => e.currentTarget.paused && setBusy(false)}
        onEnded={() => party.atEnd(() => void ((queued && party.ended()) || (upNext ? goTo(upNext.Id) : party.ended() || back())))}
      />
      {busy && !err && <div className="spin" />}
      {err && (
        <div className="note note--over">
          <p>{err}</p>
          <p>Press OK to try again, or Back to leave.</p>
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
      {party.active && <PartyOverlay player={party} chat />}
      {party.active && !party.party.state.started && (
        <div className="pinvite">
          <p>Friends join with this code</p>
          <b>
            {code.slice(0, 3)} {code.slice(3)}
          </b>
          <p>in Vigfin under Watch Party. {party.party.info.startsAt ? `It starts at ${clockTime(party.party.info.startsAt)}.` : 'Press play when everyone is here.'}</p>
        </div>
      )}
      <div className={`osd ${show ? 'osd--in' : ''}`}>
        <p className="osd__time">
          <b>{clock(Date.now())}</b>
          {total > 0 && !paused && ` ·  Ends at ${clock(Date.now() + ((total - shown) * 1000) / speed)}`}
        </p>
        <div className="osd__bottom">
          <h1>{isEp ? it?.SeriesName : it?.Name}</h1>
          {isEp && it && (
            <h3>
              {episodeLabel(it)} {it.Name}
            </h3>
          )}
          <div className="seekrow" data-row>
            <span>{fmt(shown)}</span>
            <div className="seekbar" data-focus tabIndex={-1}>
              <i className="seekbar__track" />
              <i className="seekbar__fill" style={{ transform: `scaleX(${pct})` }} />
              <i className="seekbar__dot" style={{ left: `${pct * 100}%` }} />
              {scrub !== null && tp && (
                <div className="seekbar__pic" style={{ left: `${Math.min(88, Math.max(12, pct * 100))}%` }}>
                  <Thumb info={tp.info} url={tp.url} t={scrub} w={360} />
                </div>
              )}
            </div>
            <span>-{fmt(total - shown)}</span>
          </div>
          <div className="acts" data-row data-remember>
            <button className="btn" data-autofocus onClick={() => toggle()}>
              {paused ? <IPlay /> : <IPause />}
              {paused ? 'Play' : 'Pause'}
            </button>
            {upNext && (
              <button className="btn" onClick={toNext}>
                <INextEp />
                {upNext.Type === 'Episode' ? 'Next episode' : 'Play next'}
              </button>
            )}
            <button className="btn" onClick={() => setMenu('party')}>
              <IParty />
              Party
            </button>
            {list.length > 1 && (
              <button className="btn" onClick={() => setMenu('episodes')}>
                Episodes
              </button>
            )}
            <button className="btn" onClick={() => setMenu('subs')}>
              Subtitles
            </button>
            {audios.length > 1 && (
              <button className="btn" onClick={() => setMenu('audio')}>
                Audio
              </button>
            )}
            <button className="btn" onClick={() => setMenu('quality')}>
              {quality ? shortLabel(quality) : 'Quality'}
            </button>
            <button className="btn" onClick={() => setMenu('speed')}>
              {speed === 1 ? 'Speed' : `${speed}x`}
            </button>
            <button className="btn" onClick={() => (seekTo(0), poke())}>
              From start
            </button>
          </div>
        </div>
      </div>
      {/* after the controls, so their shading doesn't dim the captions */}
      <div className={show ? 'caps--up' : ''}>
        <Captions video={video} index={sub} rev={streams} quiet={subsOff} />
      </div>
      {skipping && !menu && scrub === null && (
        <div data-row className={`skiprow ${show ? 'skiprow--up' : ''}`}>
          <button className="btn skip" onClick={skip}>
            {goNext ? (upNext!.Type === 'Episode' ? 'Next Episode' : 'Play Next') : SKIP[seg!.type]}
          </button>
        </div>
      )}
      {open && <Menu key={menu} title={open.title} options={open.options} onClose={() => setMenu(null)} />}
    </div>
  );
}
