import { useSyncExternalStore } from 'react';
import { authHeader, maybeSession, session } from '../api/jellyfin';
import { PROTOCOL, SOUND_ACK, SOUND_BEHIND, type ClientMsg, type Command, type Device, type ErrorCode, type LogEntry, type Member, type PartyState, type PartySummary, type QueueEntry, type RoomInfo, type ServerMsg } from '../../party/protocol';
import { positionAt } from '../../party/protocol';
import { appConfig } from './config';
import { PartyClock } from './partyClock';

export { positionAt };
export type { LogEntry, Member, PartyState, PartySummary, QueueEntry };

// One connection to the watch party service per tab. It lives outside React, so changing episodes, leaving the
// player or losing the connection for a while doesn't leave the party.

export interface Party {
  /** off: not in a party. connecting: first time. on. lost: reconnecting, the last known state still counts. */
  status: 'off' | 'connecting' | 'on' | 'lost';
  me: string;
  info: RoomInfo;
  state: PartyState;
  members: Member[];
  log: LogEntry[];
  queue: QueueEntry[];
}
const OFF: Party = {
  status: 'off',
  me: '',
  info: { code: '', host: '', hostOnly: false, wait: true },
  state: { item: '', phase: 'paused', pos: 0, at: 0, rate: 1, epoch: 0, waitingFor: [], started: false },
  members: [],
  log: [],
  queue: [],
};
const WHY: Record<ErrorCode, string> = {
  auth: 'Your sign-in has expired. Sign in again to join.',
  busy: "The server isn't answering right now.",
  gone: 'That watch party is over, or the code is wrong.',
  full: 'That watch party is full.',
  kicked: 'You were removed from the watch party.',
  ended: 'The watch party has ended.',
  replaced: 'The watch party was opened in another tab.',
  limit: 'Too many tries. Wait a minute and try again.',
  version: 'Vigfin was updated. Reload the page to join.',
};

let party = OFF;
const subs = new Set<() => void>();
function set(p: Partial<Party>) {
  party = { ...party, ...p };
  subs.forEach((f) => f());
}
export const subscribeParty = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};
export const getParty = () => party;
export const useParty = () => useSyncExternalStore(subscribeParty, getParty);

// things that happen once, as opposed to state
export type PartyEvent =
  | { type: 'react'; name: string; e: string }
  | { type: 'log'; entry: LogEntry }
  | { type: 'over'; why: string }
  // for voice chat (voice.ts)
  | { type: 'welcome' }
  | { type: 'sound'; data: ArrayBuffer }
  | { type: 'voice'; msg: Extract<ServerMsg, { t: 'signal' | 'uplink' | 'voice-full' }> };
const listeners = new Set<(e: PartyEvent) => void>();
export function onPartyEvent(f: (e: PartyEvent) => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}
const tell = (e: PartyEvent) => listeners.forEach((f) => f(e));

export const clock = new PartyClock();
export const isHost = (p: Party) => !!p.info.host && p.info.host === maybeSession()?.userId;
export const mayControl = (p: Party) => !p.info.hostOnly || isHost(p);
/** A scheduled party that is still gathering: only the host can start it before its time. */
export const mayStart = (p: Party) => mayControl(p) && (!p.info.startsAt || clock.now() >= p.info.startsAt || isHost(p));

// ---------- connection ----------
const KEY = 'vigfin.party';
interface Seat {
  code: string;
  member?: { id: string; key: string };
  /** Came to watch, not only to chat: goes to the video when the party picks one. */
  follow?: boolean;
}
let seat: Seat | null = null;
let ws: WebSocket | null = null;
let watching = false;
let follow = false;
/** Whether this device goes along when the party picks its first video. */
export const follows = () => !!seat?.follow;
let tries = 0;
let retryTimer = 0;
let beat = 0;
let heard = 0;
/** Connections that were opened but not let into the party yet. */
const tryouts = new Set<WebSocket>();
let tried = 0;
let looked = 0;
/** What went wrong with the last connection, for the server's log. */
let reason = '';
/** Goes up with every connection: the server then knows nothing of what was said before. */
export let connection = 0;
// bytes of sound on this connection, both ways, and how much of it the other end has confirmed
let soundIn = 0;
let soundOut = 0;
let told = 0;
let acked = -1;

/** Something arrives every 3 seconds, so after this long the connection hangs and others are tried next to it... */
const SILENT = 7000;
/** ...and after this long the party counts as out of reach. */
const GIVE_UP = 16_000;
/** How long a new connection gets to answer before the next is tried as well. */
const ANSWER = 4000;
let first: { ok: () => void; fail: (e: Error) => void } | null = null;
let create: { item: string; pos: number } | undefined;

function device(): Device {
  if (document.documentElement.dataset.platform) return 'tv'; // set by the TV app
  return matchMedia('(pointer: coarse)').matches ? 'phone' : 'computer';
}
function remember(s: Seat | null) {
  seat = s;
  try {
    if (s) sessionStorage.setItem(KEY, JSON.stringify(s));
    else sessionStorage.removeItem(KEY);
  } catch {
    /* private mode: a reload then means joining again */
  }
}

const pinging = (): ClientMsg => ({ t: 'ping', c: clock.local(), rtt: Math.round(clock.rtt) });
const ping = () => send(pinging());
export function send(m: ClientMsg) {
  if (ws?.readyState === 1) ws.send(JSON.stringify(m));
}
/** A frame of sound. Left out when the connection is behind: late sound is worse than none. */
export function sendSound(frame: ArrayBuffer) {
  // what waits further on, in a tunnel or a router, only shows in what the server says it has received
  if (ws?.readyState !== 1 || ws.bufferedAmount > 16_000 || (acked >= 0 && soundOut - acked > SOUND_BEHIND)) return;
  soundOut += frame.byteLength;
  ws.send(frame);
}

function hangUp(s: WebSocket) {
  s.onopen = s.onmessage = s.onclose = s.onerror = null;
  s.close();
}
function drop() {
  window.clearInterval(beat);
  window.clearTimeout(retryTimer);
  if (ws) hangUp(ws);
  ws = null;
  tryouts.forEach(hangUp);
  tryouts.clear();
}
function finish(why?: string) {
  drop();
  remember(null);
  create = undefined;
  const was = party.status;
  if (was !== 'off') set(OFF);
  if (first) {
    first.fail(new Error(why ?? ''));
    first = null;
  } else if (why && was !== 'off') tell({ type: 'over', why });
}
/** The connection is gone. New ones are tried until one of them answers. */
function lost(why: string) {
  reason = why;
  if (ws) hangUp(ws);
  ws = null;
  if (party.status === 'on') set({ status: 'lost' });
  again();
}
function again() {
  // the very first connection: say so instead of trying forever
  if (first && tries >= 3 && !tryouts.size) return finish("Watch parties can't be reached right now. Try again in a moment.");
  window.clearTimeout(retryTimer);
  retryTimer = window.setTimeout(attempt, Math.min(8000, 400 * 2 ** tries++) * (0.7 + Math.random() * 0.6));
}

/*
  A connection can hang: it is open, but nothing gets through, while a new one works right away. So a silent one is not
  waited for. New ones are opened next to it, a few at a time, and the first to be let into the party is used from then
  on. When the silent one comes back to life before that, it simply goes on.
*/
function connect() {
  drop();
  heard = looked = clock.local();
  let n = 0;
  beat = window.setInterval(() => {
    const t = clock.local();
    // the browser paused this page for a while: what arrived meanwhile is only handled after this
    const paused = t - looked > 4000;
    looked = t;
    const slept = clock.slept();
    if (paused || slept || ++n % 3 === 0) ping();
    if (!ws) return;
    if (paused) heard = Math.max(heard, t - 5000);
    const silent = t - heard;
    if (silent > SILENT) {
      reason = `nothing arrived for ${Math.round(silent / 1000)} s`;
      if (silent > GIVE_UP) lost(reason);
      else if (t - tried > 3000) attempt();
    }
  }, 1000);
  attempt();
}
function attempt() {
  window.clearTimeout(retryTimer);
  const s = maybeSession();
  if (!s) return finish();
  // the oldest had its chance
  if (tryouts.size >= 3) {
    const [old] = tryouts;
    tryouts.delete(old);
    hangUp(old);
  }
  const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/watch-party/socket`);
  sock.binaryType = 'arraybuffer';
  tryouts.add(sock);
  tried = clock.local();
  const at = Date.now();
  const say = (m: ClientMsg) => sock.readyState === 1 && sock.send(JSON.stringify(m));
  sock.onopen = () => {
    for (let i = 0; i < 4; i++) window.setTimeout(() => say(pinging()), i * 120);
    say({ t: 'hello', v: PROTOCOL, token: s.token, device: device(), watching, at, ...(reason ? { why: reason } : {}), ...(seat ? { code: seat.code, member: seat.member } : { create }) });
  };
  sock.onmessage = (e) => {
    if (sock === ws) heard = clock.local();
    if (typeof e.data !== 'string') {
      if (sock !== ws) return;
      soundIn += e.data.byteLength;
      if (soundIn - told > SOUND_ACK) say({ t: 'heard', n: (told = soundIn) });
      return tell({ type: 'sound', data: e.data });
    }
    let m: ServerMsg;
    try {
      m = JSON.parse(e.data);
    } catch {
      return;
    }
    if (sock === ws) {
      // replaced by an attempt of our own, which is about to take over or was given up just now
      if (m.t === 'error' && m.code === 'replaced' && clock.local() - tried < 30_000) return tryouts.size ? undefined : lost('replaced');
      return receive(m);
    }
    if (m.t === 'welcome') {
      tryouts.delete(sock);
      if (ws) hangUp(ws);
      tryouts.forEach(hangUp);
      tryouts.clear();
      window.clearTimeout(retryTimer);
      ws = sock;
      heard = clock.local();
      soundIn = soundOut = told = 0;
      acked = -1;
      reason = '';
      receive(m);
    } else if (m.t === 'pong') receive(m);
    else if (m.t === 'error' && m.code === 'replaced') sock.onclose?.(new CloseEvent('close')); // by a later attempt
    else if (m.t === 'error' && m.code !== 'busy') receive(m);
  };
  sock.onclose = (e) => {
    sock.onclose = null;
    if (sock === ws) return lost(`closed with ${e.code}`);
    tryouts.delete(sock);
    if (!ws && !tryouts.size) again();
  };
  // an attempt that hangs is not waited for either
  if (!ws)
    retryTimer = window.setTimeout(() => {
      if (first && tryouts.size >= 3) {
        tries = 3;
        tryouts.forEach(hangUp);
        tryouts.clear();
        return again();
      }
      attempt();
    }, ANSWER);
}

function receive(m: ServerMsg) {
  switch (m.t) {
    case 'pong':
      return clock.add(m.c, m.s);
    case 'welcome':
      tries = 0;
      connection++;
      create = undefined;
      remember({ code: m.info.code, member: { id: m.me, key: m.key }, follow: seat?.follow ?? follow });
      set({ status: 'on', me: m.me, info: m.info, state: m.state, members: m.members, log: m.log, queue: m.queue ?? [] });
      tell({ type: 'welcome' });
      first?.ok();
      first = null;
      return;
    case 'state':
      return set({ state: m.state });
    case 'members':
      return set({ info: m.info, members: m.members });
    case 'log': {
      const i = party.log.findIndex((x) => x.id === m.entry.id);
      set({ log: i < 0 ? [...party.log.slice(-150), m.entry] : party.log.map((x) => (x.id === m.entry.id ? m.entry : x)) });
      return tell({ type: 'log', entry: m.entry });
    }
    case 'react':
      return tell({ type: 'react', name: m.name, e: m.e });
    case 'queue':
      return set({ queue: m.queue });
    case 'signal':
    case 'uplink':
    case 'voice-full':
      return tell({ type: 'voice', msg: m });
    case 'heard':
      acked = m.n;
      return;
    case 'error':
      if (m.code === 'busy') return lost('busy');
      return finish(WHY[m.code]);
  }
}

// come back at once when the phone wakes up or finds a network, instead of at the next try
const wake = () => {
  if (!seat || document.hidden) return;
  if (party.status === 'lost') {
    tries = 0;
    attempt();
  } else if (party.status === 'on') {
    clock.slept();
    ping();
    // no answer within 2.5 s: the connection died while asleep
    const asked = clock.local();
    window.setTimeout(() => {
      if (party.status !== 'on' || heard >= asked) return;
      reason = 'woke up';
      attempt();
    }, 2500);
  }
};
addEventListener('online', wake);
document.addEventListener('visibilitychange', wake);

function enter(watch: boolean) {
  watching = watch;
  tries = 0;
  set({ ...OFF, status: 'connecting' });
  return new Promise<void>((ok, fail) => {
    first = { ok, fail };
    connect();
  });
}

// ---------- what the app calls ----------

/** Without an item, people gather first and pick something together. */
export function createParty(item = '', pos = 0) {
  if (party.status !== 'off') leaveParty();
  remember(null);
  create = { item, pos };
  follow = true;
  return enter(!!item);
}
/** `picked`: whether there is a video to open right away. */
export function joinParty(code: string, watch: boolean, picked = true) {
  if (party.info.code === code && party.status !== 'off') {
    if (seat) remember({ ...seat, follow: watch });
    setWatching(watch && !!party.state.item);
    return Promise.resolve();
  }
  if (party.status !== 'off') leaveParty();
  remember({ code, follow: watch });
  return enter(watch && picked);
}
export function leaveParty() {
  send({ t: 'leave' });
  finish();
}
export function changeSettings(s: { hostOnly?: boolean; wait?: boolean }) {
  set({ info: { ...party.info, ...s } }); // the switch moves at once; the server's answer follows
  send({ t: 'settings', ...s });
}
export const endParty = () => send({ t: 'end' });
/** After a reload: take the same seat again. */
export function resumeParty() {
  if (party.status !== 'off' || !maybeSession()) return;
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Seat | null;
    if (!s?.code) return;
    seat = s;
    watching = false;
    tries = 0;
    set({ ...OFF, status: 'connecting' });
    connect(); // keeps trying: the party goes on without this page
  } catch {
    /* nothing to resume */
  }
}
/** Whether this device shows the video. Off is sent a moment later, because the next episode closes and reopens the player. */
export function setWatching(on: boolean) {
  window.clearTimeout(watchTimer);
  if (watching === on) return;
  watchTimer = window.setTimeout(
    () => {
      watching = on;
      send({ t: 'watching', on });
    },
    on ? 0 : 400,
  );
}
let watchTimer = 0;

/** Ask for a change, and show it right away. The answer replaces the guess; so does a refusal. */
export function control(c: Command) {
  const s = party.state;
  const next: Partial<PartyState> = {};
  if (c.t === 'play') next.phase = 'waiting';
  else if (c.t === 'pause' || c.t === 'ended') Object.assign(next, { phase: 'paused', pos: c.pos });
  else if (c.t === 'seek') Object.assign(next, { phase: s.phase === 'paused' ? 'paused' : 'waiting', pos: c.pos });
  // -1: "ready" can't be meant for a state the server hasn't confirmed
  if (next.phase) set({ state: { ...s, ...next, epoch: -1 } });
  send(c);
}

export const addToQueue = (items: string[], first = false) => send({ t: 'queue-add', items, first });

const ask = async <T>(path: string, method = 'GET', body?: object): Promise<T> => {
  const r = await fetch(`/watch-party/${path}`, { method, headers: { Authorization: authHeader(session().token) }, body: body && JSON.stringify(body), cache: 'no-store' });
  if (r.status === 404) throw new Error(WHY.gone);
  if (r.status === 409) throw new Error(path === 'plan' ? 'You have too many parties planned. Cancel one first.' : 'That party has already started.');
  if (r.status === 429) throw new Error(WHY.limit);
  if (!r.ok || !r.headers.get('content-type')?.includes('json')) throw new Error("Watch parties can't be reached right now.");
  return r.json();
};
export const peekParty = (code: string) => ask<PartySummary>(`room/${code}`);
export const myParties = () => ask<PartySummary[]>('mine');
/** A party for later. It starts by itself at `at` when the host is there. */
export const planParty = (item: string, at: number) => ask<PartySummary>('plan', 'POST', { item, at: at });
export const movePlan = (code: string, at: number) => ask<PartySummary>(`room/${code}/time`, 'POST', { at: at });
export const cancelPlan = (code: string) => ask<unknown>(`room/${code}`, 'DELETE');
export const sayComing = (code: string, coming: boolean) => ask<PartySummary>(`room/${code}/going`, 'POST', { coming });

/** The link friends open. Someone at home has a home address in the address bar, which is no use to friends elsewhere. */
async function address() {
  const { publicOrigin } = await appConfig();
  const h = location.hostname;
  const home = !h.includes('.') || /^(10|127|192\.168|172\.(1[6-9]|2\d|3[01])|100\.\d+)\./.test(h) || /\.(local|lan|home|ts\.net)$/.test(h);
  return { origin: home && publicOrigin ? publicOrigin : location.origin, homeOnly: home && !publicOrigin };
}
export const inviteAddress = () => address().then((a) => a.origin);
export async function inviteLink(code: string) {
  const { origin, homeOnly } = await address();
  return { url: `${origin}/party/${code}`, homeOnly };
}

const time = (s = 0) => {
  const m = Math.floor(s / 60);
  const two = (n: number) => String(Math.floor(n)).padStart(2, '0');
  return m >= 60 ? `${Math.floor(m / 60)}:${two(m % 60)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
};
/** One line for something that happened. */
export function eventText(e: LogEntry): string {
  const n = e.name;
  switch (e.ev) {
    case 'created': return `${n} started the party`;
    case 'join': return `${n} joined`;
    case 'leave': return `${n} left`;
    case 'lost': return `${n} lost connection`;
    case 'kick': return `${n} was removed`;
    case 'host': return `${n} is now the host`;
    case 'play': return `${n} pressed play`;
    case 'pause': return `${n} paused at ${time(e.n)}`;
    case 'seek': return `${n} jumped to ${time(e.n)}`;
    case 'rate': return `${n} set the speed to ${e.n}x`;
    case 'item': return `${n} changed what's playing`;
    case 'hold': return `Waiting for ${n} to buffer`;
    case 'without': return `Went on without ${n}, who will catch up`;
    case 'slow': return `${n}'s connection is slow, so the party no longer waits for it`;
    case 'end': return 'The end';
    case 'settings': return `${n} changed the party settings`;
    case 'queue': return `${n} added ${e.n === 1 ? 'something' : `${e.n} titles`} to Up next`;
    case 'voice': return `${n} joined the voice chat`;
    case 'auto': return "It's time. Enjoy!";
    default: return '';
  }
}
export const names = (list: string[]) => (list.length < 2 ? (list[0] ?? '') : list.length > 3 ? `${list.length} people` : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);
