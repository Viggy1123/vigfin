import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useNavigate } from 'react-router-dom';
import { TICKS_PER_SEC } from '../api/jellyfin';
import { connection, clock, control, getParty, mayControl, mayStart, send, setWatching, useParty } from './party';
import { clockTime } from './partyPlan';
import { movieTime } from './movieClock';
import { PartySync } from './partySync';
import { positionAt, type Status } from '../../party/protocol';

/**
 * Connects a player page to the watch party. While the party watches this video, `active` is true and the player
 * hands play, pause, seek, speed and "next episode" to the functions here instead of doing them itself.
 */
export function usePartyPlayer(video: RefObject<HTMLVideoElement | null>, id: string, o: { canNudge: () => boolean; background?: boolean; onRate: (r: number) => void; reopen?: () => void }) {
  const nav = useNavigate();
  const party = useParty();
  const [blocked, setBlocked] = useState(false);
  const [notice, setNotice] = useState('');
  const here = party.status !== 'off' && party.state.item === id;
  const active = here && party.status !== 'connecting';
  const cur = useRef({ id, o, nav });
  cur.current = { id, o, nav };
  /** The party's video as this page last acted on it, and the one it is leaving to follow the party. */
  const was = useRef(party.state.item);
  const leaving = useRef('');
  useEffect(() => void (leaving.current = ''), [id]);

  const api = useMemo(() => {
    let timer = 0;
    let endTimer = 0;
    let sent = { s: '' as Status | '', epoch: 0, at: 0, over: 0 };
    const mine = () => {
      const p = getParty();
      return p.status !== 'off' && p.status !== 'connecting' && p.state.item === cur.current.id ? p : null;
    };
    const say = (m: string) => {
      setNotice(m);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setNotice(''), 3500);
    };
    const sync = new PartySync({
      video: () => video.current,
      state: () => mine()?.state ?? null,
      now: clock.now,
      online: () => getParty().status === 'on',
      mayControl: () => mayControl(getParty()),
      report: (s, epoch, pos) => {
        const p = getParty();
        if (p.status !== 'on') return;
        const t = performance.now();
        const same = sent.s === s && sent.epoch === epoch && sent.over === connection;
        // repeat it when the party still seems to be waiting for this device
        if (same && (!p.state.waitingFor.includes(p.me) || t - sent.at < 1000)) return;
        sent = { s, epoch, at: t, over: connection };
        send({ t: 'status', s, epoch, pos });
      },
      control,
      onBlocked: setBlocked,
      inBackground: () => cur.current.o.background !== false,
      canNudge: () => cur.current.o.canNudge(),
      reopen: () => cur.current.o.reopen?.(),
    });
    /** Runs `fn` for the party. False: not in a party, do it the normal way. */
    const shared = (fn: () => void) => {
      const p = mine();
      if (!p) return false;
      if (!mayControl(p)) {
        const host = p.members.find((m) => m.user === p.info.host)?.name;
        say(`Only ${host ?? 'the host'} can control this party`);
      } else {
        fn();
        if (p.status !== 'on') say("Reconnecting. You'll be back in step with the others in a moment");
      }
      return true;
    };
    const play = () => {
      const p = getParty();
      if (p.state.phase !== 'paused' || mayStart(p)) return sync.play();
      say(`It starts at ${clockTime(p.info.startsAt!)}. Only the host can start it sooner`);
    };
    return {
      sync,
      toggle: () => shared(() => (getParty().state.phase === 'paused' || video.current?.paused && getParty().status !== 'on' ? play() : sync.pause())),
      play: () => shared(play),
      pause: () => shared(() => sync.pause()),
      seek: (t: number) => shared(() => sync.seek(t)),
      rate: (rate: number) => shared(() => control({ t: 'rate', rate })),
      next: (item: string) => {
        const p = mine();
        if (!p || p.status !== 'on') return false; // offline: go there alone, the others will be there too
        return shared(() => control({ t: 'item', item, from: p.state.item }));
      },
      /** Go to this entry of the queue. */
      skip: (entry: string) => shared(() => control({ t: 'next', id: entry })),
      /** The video finished and the queue comes next, or nothing does. */
      ended: () => {
        const p = mine();
        if (!p) return false;
        control({ t: 'ended', item: p.state.item, pos: video.current ? Math.max(0, movieTime(video.current)) : p.state.pos });
        return true;
      },
      /** A converted stream can run out a few seconds before the movie does. Runs `fn` once the others are there too. */
      atEnd: (fn: () => void) => {
        // someone else's player got to the end first and the party is already on to the next video, which opens here in a moment
        const { id } = cur.current;
        const { status, state } = getParty();
        if (status !== 'off' && state.item && state.item !== id && (was.current === id || leaving.current === id)) return;
        const p = mine();
        const len = video.current?.duration ?? 0;
        const left = p?.state.phase === 'playing' ? (len - positionAt(p.state, clock.now())) / p.state.rate : 0;
        if (!p || !(left > 0.7)) return fn();
        window.clearTimeout(endTimer);
        const { epoch, item } = p.state;
        endTimer = window.setTimeout(() => {
          const s = mine()?.state;
          if (s?.item === item && s.epoch === epoch && s.phase === 'playing') fn();
        }, Math.min(left, 12) * 1000);
      },
      /** A stream is about to load: where it should start, or undefined outside a party. */
      loadAt: () => {
        if (getParty().status === 'connecting') return null;
        const t = mine() ? sync.target() : undefined;
        if (t !== undefined) sync.loading();
        return t === undefined ? undefined : Math.round(t * TICKS_PER_SEC);
      },
      /** The tap that browsers want before they play anything. */
      unblock: () => sync.play(),
    };
  }, [video]);

  // this device counts as watching while the party's video is open
  useEffect(() => {
    if (!active) return;
    setWatching(true);
    return () => setWatching(false);
  }, [active]);

  useEffect(() => {
    if (!active) return;
    const v = video.current;
    if (!v) return;
    const { sync } = api;
    const tick = () => sync.tick();
    const on: [string, () => void][] = [
      ['pause', () => sync.onPause()], ['play', () => sync.onPlay()], ['seeking', () => sync.onSeeking()],
      ['canplay', tick], ['seeked', tick], ['playing', tick],
    ];
    on.forEach(([e, f]) => v.addEventListener(e, f));
    const t = window.setInterval(tick, 250);
    document.addEventListener('visibilitychange', tick);
    // headphones, keyboards and the lock screen
    const ms = navigator.mediaSession;
    const keys: [MediaSessionAction, MediaSessionActionHandler][] = [
      ['play', () => api.play()], ['pause', () => api.pause()], ['seekto', (d) => d.seekTime !== undefined && api.seek(d.seekTime)],
    ];
    const setKeys = (off?: boolean) =>
      keys.forEach(([k, f]) => {
        try {
          ms?.setActionHandler(k, off ? null : f);
        } catch {
          /* not supported here */
        }
      });
    setKeys();
    tick();
    return () => {
      on.forEach(([e, f]) => v.removeEventListener(e, f));
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', tick);
      setKeys(true);
      sync.stop();
    };
  }, [active, api, video]);

  // everything the party changes takes effect at once, not at the next tick
  useEffect(() => {
    if (active) api.sync.tick();
  }, [active, party.state, api]);
  useEffect(() => {
    if (active) cur.current.o.onRate(party.state.rate);
  }, [active, party.state.rate]);

  // the party moved on to another video: follow it
  useEffect(() => {
    const before = was.current;
    was.current = party.state.item;
    if (before && before === cur.current.id && party.state.item && party.state.item !== before) {
      leaving.current = before;
      cur.current.nav(`/play/${party.state.item}`, { replace: true });
    }
  }, [party.state.item]);

  return { ...api, active, party, blocked: blocked && active, notice };
}
export type PartyPlayer = ReturnType<typeof usePartyPlayer>;
