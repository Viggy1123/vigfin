import { CHAT_MAX, positionAt, REACTIONS, type Command, type Device, type ErrorCode, type EventKind, type LogEntry, type Member, type PartyState, type PartySummary, type RoomInfo, type ServerMsg, type Status } from './protocol';

// The rules of one watch party. No sockets or timers in here: the hub passes messages in, calls tick() a few
// times a second, and delivers what `send` is given. That keeps all of it testable with a fake clock.

/** How long the group waits for slow members before going on without them. They catch up by themselves. */
const WAIT_START = 15_000;
const WAIT_ITEM = 25_000;
const WAIT_JUMP = 12_000;
/** Someone who stalls this often in this time no longer pauses the group. */
const HOLDS = 4;
const HOLDS_WINDOW = 5 * 60_000;
const LOST_AFTER = 30_000;
const HOST_GONE = 60_000;
const FORGET_AFTER = 5 * 60_000;
const LOG_MAX = 100;
export const MEMBERS_MAX = 30;

interface Person extends Member {
  key: string;
  rtt: number;
  joined: number;
  offlineSince: number;
  lostNoted: boolean;
  holds: number[];
}
export interface Saved {
  info: RoomInfo;
  owner: string;
  state: PartyState;
  log: LogEntry[];
  seen: Record<string, { name: string; at: number }>;
  banned: string[];
}
export interface Who {
  user: string;
  name: string;
  device: Device;
  watching: boolean;
}

const round = (n: number) => Math.round(n * 1000) / 1000;
const okPos = (n: unknown): n is number => typeof n === 'number' && isFinite(n) && n >= 0 && n < 360_000;
const okItem = (s: unknown): s is string => typeof s === 'string' && /^[\w-]{1,64}$/.test(s);

export class Room {
  info: RoomInfo;
  state: PartyState;
  log: LogEntry[] = [];
  people = new Map<string, Person>();
  /** Everyone who has been here, so they can find the party again on another device. */
  seen: Saved['seen'] = {};
  banned = new Set<string>();
  /** Set when the party is over and the hub should drop it. */
  over = false;
  emptySince: number;
  /** Something changed that is worth writing to disk. */
  dirty = true;
  private owner: string;
  private hostGoneSince = 0;
  private deadline = 0;

  constructor(
    code: string,
    by: { user: string; name: string },
    start: { item: string; pos: number },
    private now: () => number,
    private newId: () => string,
    private send: (msg: ServerMsg, to?: string) => void,
    saved?: Saved,
  ) {
    this.emptySince = now();
    this.owner = by.user;
    this.info = { code, host: by.user, hostOnly: false, wait: true };
    this.state = { item: start.item, phase: 'paused', pos: okPos(start.pos) ? round(start.pos) : 0, at: 0, rate: 1, epoch: 1, waitingFor: [], started: false };
    if (saved) {
      this.info = saved.info;
      this.owner = saved.owner;
      this.state = { ...saved.state, waitingFor: [] };
      this.log = saved.log;
      this.seen = saved.seen;
      this.banned = new Set(saved.banned);
      this.deadline = now() + WAIT_JUMP; // interrupted while waiting: give everyone time to reconnect
      this.restored = this.state.phase === 'waiting';
    } else {
      this.seen[by.user] = { name: by.name, at: now() };
      this.note('created', by);
    }
  }
  private restored = false;

  save(): Saved {
    return { info: this.info, owner: this.owner, state: this.state, log: this.log, seen: this.seen, banned: [...this.banned] };
  }

  summary(): PartySummary {
    const names = [...new Set(this.online().map((p) => p.name))];
    return { code: this.info.code, item: this.state.item, host: this.seen[this.info.host]?.name ?? '', names, phase: this.state.phase, started: this.state.started };
  }

  members(): Member[] {
    return [...this.people.values()].map(({ id, user, name, device, watching, online, status }) => ({ id, user, name, device, watching, online, status }));
  }
  online() {
    return [...this.people.values()].filter((p) => p.online);
  }

  // ---------- coming and going ----------

  /** Returns the member id and what to tell them first, or why they can't come in. */
  join(who: Who, back?: { id: string; key: string }): { id: string; welcome: ServerMsg } | { error: ErrorCode } {
    if (this.over) return { error: 'ended' };
    if (this.banned.has(who.user)) return { error: 'kicked' };
    const t = this.now();
    const old = back && this.people.get(back.id);
    let p: Person;
    if (old && old.key === back.key && old.user === who.user) {
      p = old;
      if (p.lostNoted) this.note('join', who);
      Object.assign(p, { online: true, watching: who.watching, status: 'loading', offlineSince: 0, lostNoted: false });
    } else {
      if (this.online().length >= MEMBERS_MAX) return { error: 'full' };
      p = { ...who, id: this.newId(), key: this.newId() + this.newId(), online: true, status: 'loading', rtt: 100, joined: t, offlineSince: 0, lostNoted: false, holds: [] };
      const before = this.seen[who.user];
      const here = this.online().some((x) => x.user === who.user);
      this.people.set(p.id, p);
      // a second device, or the same person right after a hiccup, is not news
      if (!here && (!before || t - before.at > 60_000)) this.note('join', who);
    }
    this.seen[who.user] = { name: who.name, at: t };
    this.emptySince = 0;
    if (who.user === this.owner && this.info.host !== this.owner) this.info = { ...this.info, host: this.owner };
    if (who.user === this.info.host) this.hostGoneSince = 0;
    // people still arriving are waited for; once the video runs, a newcomer catches up instead
    if (p.watching && this.state.phase === 'paused') this.state = { ...this.state, waitingFor: [...new Set([...this.state.waitingFor, p.id])] };
    this.sendState();
    this.sendMembers();
    return { id: p.id, welcome: { t: 'welcome', me: p.id, key: p.key, now: t, info: this.info, state: this.state, members: this.members(), log: this.log } };
  }

  drop(id: string) {
    const p = this.people.get(id);
    if (!p || !p.online) return;
    p.online = false;
    p.offlineSince = this.now();
    this.seen[p.user] = { name: p.name, at: p.offlineSince };
    this.left(p);
  }

  leave(id: string) {
    const p = this.people.get(id);
    if (!p) return;
    this.people.delete(id);
    this.seen[p.user] = { name: p.name, at: 0 };
    if (!this.online().some((x) => x.user === p.user)) {
      this.note('leave', p);
      if (p.user === this.info.host) this.passHost();
    }
    this.left(p);
  }

  private left(p: Person) {
    if (!this.online().length) this.emptySince = this.now();
    if (p.user === this.info.host && !this.online().some((x) => x.user === p.user)) this.hostGoneSince = this.now();
    this.arrived(p.id);
    this.sendMembers();
  }

  private passHost() {
    const next = this.online().sort((a, b) => Number(b.watching) - Number(a.watching) || a.joined - b.joined).find((p) => p.user !== this.info.host);
    if (!next) return;
    this.info = { ...this.info, host: next.user };
    this.hostGoneSince = 0;
    this.note('host', next);
  }

  private isHost = (p: Person) => p.user === this.info.host;

  // ---------- playback ----------

  private lead() {
    const slowest = Math.max(0, ...this.online().filter((p) => p.watching).map((p) => p.rtt));
    return Math.min(1200, Math.max(250, slowest * 0.75 + 150));
  }
  /** Members worth waiting for right now. */
  private able() {
    return this.online().filter((p) => p.watching && p.status !== 'away' && p.status !== 'blocked');
  }
  private jump(over: Partial<PartyState>, wait: number) {
    this.state = { ...this.state, ...over, epoch: this.state.epoch + 1, waitingFor: this.able().map((p) => p.id) };
    this.deadline = this.now() + wait;
    this.restored = false;
    this.go();
    this.sendState();
  }
  /** Leave "waiting" once nobody is being waited for. */
  private go() {
    const s = this.state;
    if (s.phase !== 'waiting' || this.restored) return;
    if (this.info.wait && s.waitingFor.length) return;
    this.state = { ...s, phase: 'playing', at: Math.round(this.now() + this.lead()), waitingFor: [], started: true };
  }
  /** This member no longer needs waiting for. */
  private arrived(id: string) {
    if (!this.state.waitingFor.includes(id)) return;
    this.state = { ...this.state, waitingFor: this.state.waitingFor.filter((x) => x !== id) };
    this.go();
    this.sendState();
  }

  command(id: string, c: Command) {
    const p = this.people.get(id);
    if (!p) return;
    const s = this.state;
    const t = this.now();
    // the app has already acted on it, so a refusal must put it back
    const refuse = () => this.send({ t: 'state', state: this.state }, id);
    if (this.info.hostOnly && !this.isHost(p) && c.t !== 'ended') return refuse();
    switch (c.t) {
      case 'play':
        if (s.phase !== 'paused') return refuse();
        this.state = { ...s, phase: 'waiting' };
        this.restored = false;
        this.deadline = t + WAIT_START;
        this.note('play', p);
        this.go();
        return this.sendState();
      case 'pause': {
        if (s.phase === 'paused' || !okPos(c.pos)) return refuse();
        // where that person saw it stop, unless they were far from everyone else
        const here = positionAt(s, t);
        const pos = round(Math.abs(c.pos - here) < 5 ? c.pos : here);
        this.note('pause', p, pos);
        return this.jump({ phase: 'paused', pos }, 0);
      }
      case 'seek':
        if (!okPos(c.pos)) return refuse();
        this.note('seek', p, Math.round(c.pos));
        return this.jump({ phase: s.phase === 'paused' ? 'paused' : 'waiting', pos: round(c.pos) }, WAIT_JUMP);
      case 'rate':
        if (typeof c.rate !== 'number' || !(c.rate >= 0.25 && c.rate <= 3)) return refuse();
        if (c.rate === s.rate) return refuse();
        this.state = s.phase === 'playing' ? { ...s, pos: round(positionAt(s, t)), at: Math.max(t, s.at), rate: c.rate } : { ...s, rate: c.rate };
        this.note('rate', p, c.rate);
        return this.sendState();
      case 'item':
        // everyone's player asks for the next episode at the end: only the first one counts
        if (!okItem(c.item) || c.from !== s.item || c.item === s.item) return refuse();
        for (const x of this.online()) if (x.status !== 'away') x.status = 'loading';
        this.note('item', p);
        return this.jump({ phase: 'waiting', item: c.item, pos: okPos(c.pos) ? round(c.pos) : 0 }, WAIT_ITEM);
      case 'ended':
        if (c.item !== s.item || s.phase === 'paused' || !okPos(c.pos) || Math.abs(c.pos - positionAt(s, t)) > 15) return refuse();
        this.note('end', p);
        return this.jump({ phase: 'paused', pos: round(c.pos) }, 0);
    }
  }

  status(id: string, status: Status, epoch: number, pos: number) {
    const p = this.people.get(id);
    if (!p) return;
    const changed = p.status !== status;
    p.status = status;
    const s = this.state;
    if (epoch === s.epoch) {
      if (status === 'ready' || status === 'away' || status === 'blocked') this.arrived(id);
      else if (status === 'buffering' && s.phase === 'playing' && this.info.wait && p.watching) this.hold(p, pos);
    }
    if (changed) this.sendMembers();
  }

  /** Someone ran out of video: stop everyone, go back to where it stopped for them, and continue together. */
  private hold(p: Person, pos: number) {
    const t = this.now();
    p.holds = p.holds.filter((x) => t - x < HOLDS_WINDOW);
    if (p.holds.length >= HOLDS) {
      if (p.holds.length === HOLDS) {
        p.holds.push(t);
        this.note('slow', p);
      }
      return;
    }
    p.holds.push(t);
    const here = positionAt(this.state, t);
    this.note('hold', p);
    this.jump({ phase: 'waiting', pos: round(Math.max(0, here - 6, okPos(pos) ? Math.min(pos, here) : here)) }, WAIT_JUMP);
  }

  // ---------- the rest ----------

  watching(id: string, on: boolean) {
    const p = this.people.get(id);
    if (!p || p.watching === on) return;
    p.watching = on;
    p.status = 'loading';
    if (on && this.state.phase === 'paused') {
      this.state = { ...this.state, waitingFor: [...new Set([...this.state.waitingFor, id])] };
      this.sendState();
    } else if (!on) this.arrived(id);
    this.sendMembers();
  }

  chat(id: string, text: unknown) {
    const p = this.people.get(id);
    const clean = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX) : '';
    if (p && clean) this.add({ user: p.user, name: p.name, text: clean });
  }
  react(id: string, e: unknown) {
    const p = this.people.get(id);
    if (p && REACTIONS.includes(e as string)) this.send({ t: 'react', user: p.user, name: p.name, e: e as string });
  }
  rtt(id: string, ms: unknown) {
    const p = this.people.get(id);
    if (p && typeof ms === 'number' && ms >= 0 && ms < 60_000) p.rtt = ms;
  }

  settings(id: string, s: { hostOnly?: unknown; wait?: unknown }) {
    const p = this.people.get(id);
    if (!p || !this.isHost(p)) return;
    this.info = { ...this.info, ...(typeof s.hostOnly === 'boolean' ? { hostOnly: s.hostOnly } : {}), ...(typeof s.wait === 'boolean' ? { wait: s.wait } : {}) };
    this.note('settings', p);
    this.sendMembers();
    if (this.state.phase === 'waiting') {
      this.go();
      this.sendState();
    }
  }
  setHost(id: string, user: unknown) {
    const p = this.people.get(id);
    const to = this.online().find((x) => x.user === user);
    if (!p || !to || !this.isHost(p) || to.user === p.user) return;
    this.owner = to.user;
    this.info = { ...this.info, host: to.user };
    this.note('host', to);
    this.sendMembers();
  }
  /** Returns the member ids to disconnect. */
  kick(id: string, user: unknown): string[] {
    const p = this.people.get(id);
    if (!p || !this.isHost(p) || user === p.user) return [];
    const gone = [...this.people.values()].filter((x) => x.user === user);
    if (!gone.length) return [];
    this.banned.add(gone[0].user);
    delete this.seen[gone[0].user];
    this.note('kick', gone[0]);
    for (const x of gone) {
      this.send({ t: 'error', code: 'kicked' }, x.id);
      this.people.delete(x.id);
      this.arrived(x.id);
    }
    this.sendMembers();
    return gone.map((x) => x.id);
  }
  end(id: string) {
    const p = this.people.get(id);
    if (!p || !this.isHost(p)) return;
    this.over = true;
    this.send({ t: 'error', code: 'ended' });
  }

  /** Call a few times a second. */
  tick() {
    const t = this.now();
    const s = this.state;
    if (s.phase === 'waiting' && t >= this.deadline) {
      this.restored = false;
      for (const id of s.waitingFor) {
        const p = this.people.get(id);
        if (p) this.note('without', p);
      }
      this.state = { ...s, waitingFor: [] };
      this.go();
      this.sendState();
    }
    let changed = false;
    for (const p of this.people.values()) {
      if (p.online) continue;
      const gone = t - p.offlineSince;
      const other = [...this.people.values()].some((x) => x !== p && x.user === p.user);
      if (gone > LOST_AFTER && !p.lostNoted) {
        p.lostNoted = true;
        if (!other) this.note('lost', p);
      }
      if (gone > FORGET_AFTER || (gone > LOST_AFTER && other)) {
        this.people.delete(p.id);
        changed = true;
      }
    }
    if (this.hostGoneSince && t - this.hostGoneSince > HOST_GONE) {
      const was = this.info.host;
      this.passHost();
      changed ||= was !== this.info.host;
    }
    if (changed) this.sendMembers();
  }

  private note(ev: EventKind, by: { user: string; name: string }, n?: number) {
    const last = this.log[this.log.length - 1];
    // pressing "forward 10 seconds" five times is one event
    if (last && last.ev === ev && last.user === by.user && (ev === 'seek' || ev === 'rate' || ev === 'settings') && this.now() - last.at < 6000) this.add({ user: by.user, name: by.name, ev, n }, last.id);
    else this.add({ user: by.user, name: by.name, ev, n });
  }
  private add(e: Omit<LogEntry, 'id' | 'at'>, replace?: number) {
    const last = this.log[this.log.length - 1];
    const entry: LogEntry = { ...e, id: replace ?? (last?.id ?? 0) + 1, at: this.now() };
    this.log = [...(replace ? this.log.slice(0, -1) : this.log), entry].slice(-LOG_MAX);
    this.dirty = true;
    this.send({ t: 'log', entry });
  }
  private sendState() {
    this.dirty = true;
    this.send({ t: 'state', state: this.state });
  }
  private sendMembers() {
    this.dirty = true;
    this.send({ t: 'members', info: this.info, members: this.members() });
  }
}
