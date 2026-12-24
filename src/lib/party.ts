import { useSyncExternalStore } from 'react';
import { authHeader, maybeSession, session } from '../api/jellyfin';
import { PROTOCOL, type ClientMsg, type Command, type Device, type ErrorCode, type LogEntry, type Member, type PartyState, type PartySummary, type RoomInfo, type ServerMsg } from '../../party/protocol';
import { positionAt } from '../../party/protocol';
import { appConfig } from './config';
import { PartyClock } from './partyClock';

export { positionAt };
export type { LogEntry, Member, PartyState, PartySummary };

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
}
const OFF: Party = {
  status: 'off',
  me: '',
  info: { code: '', host: '', hostOnly: false, wait: true },
  state: { item: '', phase: 'paused', pos: 0, at: 0, rate: 1, epoch: 0, waitingFor: [], started: false },
  members: [],
  log: [],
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
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};
export const getParty = () => party;
export const useParty = () => useSyncExternalStore(subscribe, getParty);

// things that happen once, as opposed to state
export type PartyEvent = { type: 'react'; name: string; e: string } | { type: 'log'; entry: LogEntry } | { type: 'over'; why: string };
const listeners = new Set<(e: PartyEvent) => void>();
export function onPartyEvent(f: (e: PartyEvent) => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}
const tell = (e: PartyEvent) => listeners.forEach((f) => f(e));

export const clock = new PartyClock();
export const isHost = (p: Party) => !!p.info.host && p.info.host === maybeSession()?.userId;
export const mayControl = (p: Party) => !p.info.hostOnly || isHost(p);

// ---------- connection ----------
const KEY = 'vigfin.party';
interface Seat {
  code: string;
  member?: { id: string; key: string };
}
let seat: Seat | null = null;
let ws: WebSocket | null = null;
let watching = false;
let tries = 0;
let retryTimer = 0;
let beat = 0;
let heard = 0;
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

const ping = () => send({ t: 'ping', c: clock.local(), rtt: Math.round(clock.rtt) });
export function send(m: ClientMsg) {
  if (ws?.readyState === 1) ws.send(JSON.stringify(m));
}

function drop() {
  const old = ws;
  ws = null;
  window.clearInterval(beat);
  if (!old) return;
  old.onopen = old.onmessage = old.onclose = old.onerror = null;
  old.close();
}
function finish(why?: string) {
  drop();
  window.clearTimeout(retryTimer);
  remember(null);
  create = undefined;
  const was = party.status;
  if (was !== 'off') set(OFF);
  if (first) {
    first.fail(new Error(why ?? ''));
    first = null;
  } else if (why && was !== 'off') tell({ type: 'over', why });
}
function retry() {
  drop();
  // the very first connection: say so instead of trying forever
  if (first && tries >= 2) return finish("Watch parties can't be reached right now. Try again in a moment.");
  if (party.status === 'on') set({ status: 'lost' });
  window.clearTimeout(retryTimer);
  retryTimer = window.setTimeout(connect, Math.min(8000, 400 * 2 ** tries++) * (0.7 + Math.random() * 0.6));
}

function connect() {
  drop();
  window.clearTimeout(retryTimer);
  const s = maybeSession();
  if (!s) return finish();
  const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/watch-party/socket`);
  ws = sock;
  heard = clock.local();
  sock.onopen = () => {
    for (let i = 0; i < 4; i++) window.setTimeout(() => ws === sock && ping(), i * 120);
    send({ t: 'hello', v: PROTOCOL, token: s.token, device: device(), watching, ...(seat ? { code: seat.code, member: seat.member } : { create }) });
  };
  sock.onmessage = (e) => {
    heard = clock.local();
    let m: ServerMsg;
    try {
      m = JSON.parse(e.data);
    } catch {
      return;
    }
    receive(m);
  };
  sock.onclose = retry;
  let n = 0;
  beat = window.setInterval(() => {
    // a dead mobile connection can stay "open" for minutes, so go by whether anything still arrives
    if (clock.local() - heard > (party.status === 'on' ? 9000 : 12_000)) return retry();
    if (clock.slept() || ++n % 3 === 0) ping();
  }, 1000);
}

function receive(m: ServerMsg) {
  switch (m.t) {
    case 'pong':
      return clock.add(m.c, m.s);
    case 'welcome':
      tries = 0;
      create = undefined;
      remember({ code: m.info.code, member: { id: m.me, key: m.key } });
      set({ status: 'on', me: m.me, info: m.info, state: m.state, members: m.members, log: m.log });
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
    case 'error':
      if (m.code === 'busy') return retry();
      return finish(WHY[m.code]);
  }
}

// come back at once when the phone wakes up or finds a network, instead of at the next try
const wake = () => {
  if (!seat || document.hidden) return;
  if (party.status === 'lost') {
    tries = 0;
    connect();
  } else if (party.status === 'on') {
    clock.slept();
    ping();
    // no answer within 2.5 s: the connection died while asleep
    const asked = clock.local();
    window.setTimeout(() => party.status === 'on' && heard < asked && retry(), 2500);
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

export function createParty(item: string, pos: number) {
  if (party.status !== 'off') leaveParty();
  remember(null);
  create = { item, pos };
  return enter(true);
}
export function joinParty(code: string, watch: boolean) {
  if (party.info.code === code && party.status !== 'off') {
    setWatching(watch);
    return Promise.resolve();
  }
  if (party.status !== 'off') leaveParty();
  remember({ code });
  return enter(watch);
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

const ask = async <T>(path: string): Promise<T> => {
  const r = await fetch(`/watch-party/${path}`, { headers: { Authorization: authHeader(session().token) }, cache: 'no-store' });
  if (r.status === 404) throw new Error(WHY.gone);
  if (r.status === 429) throw new Error(WHY.limit);
  if (!r.ok || !r.headers.get('content-type')?.includes('json')) throw new Error("Watch parties can't be reached right now.");
  return r.json();
};
export const peekParty = (code: string) => ask<PartySummary>(`room/${code}`);
export const myParties = () => ask<PartySummary[]>('mine');

/** The link friends open. Someone at home has a home address in the address bar, which is no use to friends elsewhere. */
export async function inviteLink(code: string) {
  const { publicOrigin } = await appConfig();
  const h = location.hostname;
  const home = !h.includes('.') || /^(10|127|192\.168|172\.(1[6-9]|2\d|3[01])|100\.\d+)\./.test(h) || /\.(local|lan|home|ts\.net)$/.test(h);
  return { url: `${home && publicOrigin ? publicOrigin : location.origin}/party/${code}`, homeOnly: home && !publicOrigin };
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
    default: return '';
  }
}
export const names = (list: string[]) => (list.length < 2 ? (list[0] ?? '') : list.length > 3 ? `${list.length} people` : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);
