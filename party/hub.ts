import { randomBytes, randomInt } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type http from 'node:http';
import { dirname } from 'node:path';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { PROTOCOL, SOUND_ACK, SOUND_BEHIND, VOICE_FRAME_MAX, VOICE_ID, type ClientMsg, type Device, type ErrorCode, type Hello, type ServerMsg } from './protocol';
import { Room, type Saved } from './room';

const ROOMS_MAX = 100;
const SOCKETS_MAX = 500;
/** Apps ping every few seconds, so this much silence means the connection is dead even if nobody said so. */
const SILENCE = 20_000;
const EMPTY_FOR = 60 * 60_000;
const TOKEN_TTL = 5 * 60_000;
/** Parties one person can have planned at a time, and how far ahead. */
const PLANS_MAX = 10;
const PLAN_AHEAD = 90 * 24 * 60 * 60_000;
/** A listener whose connection can't keep up with the sound misses some of it, instead of hearing it later and later. */
const VOICE_BACKLOG = 32_000;

interface User {
  id: string;
  name: string;
}
/** What the hub needs from a connection: a WebSocket, or a Line for devices without them. */
interface Pipe {
  readyState: number;
  send(text: string): void;
  close(code?: number): void;
  terminate(): void;
}
interface Conn {
  ws: Pipe;
  heard: number;
  room?: Room;
  member?: string;
  /** Messages allowed right now; refills with time, so nobody can flood the others. */
  tokens: number;
  talk: number;
  /** Setting up voice takes bursts of messages, so those are counted on their own, like the frames of sound. */
  signals: number;
  frames: number;
  framed: number;
  refilled: number;
  /** Only WebSockets carry sound. */
  socket?: WebSocket;
  /** Members this one hears over a direct connection. */
  direct: Set<string>;
  /** Bytes of sound received from and sent to it, and how much of each was confirmed. */
  sound: { in: number; told: number; out: number; heard: number };
  /** The page's own time when it was begun. */
  begun: number;
  /** Why it was cut off, for the log. */
  why?: string;
  uplink: boolean;
}

/** How long a request on a line stays open when there is nothing to say. */
const HOLD = 8000;
const LINE_QUEUE_MAX = 500;

/**
 * A connection over plain web requests, for Roku, which has no secure WebSockets. The device always keeps one request
 * open; it is answered as soon as there is something to tell, and the device asks again.
 */
class Line implements Pipe {
  readyState = 1;
  private queue: string[] = [];
  private open?: http.ServerResponse;
  private timer?: ReturnType<typeof setTimeout>;
  private soon = false;

  constructor(readonly id: string, private onClose: () => void) {}

  send(text: string) {
    this.queue.push(text);
    if (this.queue.length > LINE_QUEUE_MAX) return this.terminate();
    this.flush();
  }
  /** Keep this request until there is something to answer. A newer request replaces an older one, whose device gave up on it. */
  hold(res: http.ServerResponse) {
    this.answer();
    this.open = res;
    res.on('close', () => {
      if (this.open === res) this.open = undefined;
    });
    this.timer = setTimeout(() => this.answer(), HOLD);
    if (this.queue.length || this.readyState !== 1) this.flush();
  }
  /** Messages often come in twos and threes: put them in one answer. */
  private flush() {
    if (this.soon) return;
    this.soon = true;
    setImmediate(() => {
      this.soon = false;
      this.answer();
    });
  }
  private answer() {
    clearTimeout(this.timer);
    const res = this.open;
    this.open = undefined;
    if (!res) return;
    reply(res, 200, `{"line":"${this.id}","closed":${this.readyState !== 1},"messages":[${this.queue.join(',')}]}`);
    this.queue = [];
  }
  close() {
    if (this.readyState !== 1) return;
    this.readyState = 3;
    this.flush();
    this.onClose();
  }
  terminate() {
    this.close();
  }
}
function reply(res: http.ServerResponse, status: number, body: string) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(body);
}

export interface HubOptions {
  jellyfin: string;
  /** Parties are kept here so a restart in the middle of a movie goes unnoticed. */
  file?: string;
  log?: (msg: string) => void;
}

/** Adds the watch party service (paths under /watch-party/) to a web server. */
export function createHub(o: HubOptions) {
  const rooms = new Map<string, Room>();
  const conns = new Set<Conn>();
  const lines = new Map<string, { line: Line; conn: Conn }>();
  const known = new Map<string, { user: User; at: number }>();
  const guesses = new Map<string, { n: number; at: number }>();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 65_536 /* an offer with sound and picture can be over 16 KB */ });
  const log = o.log ?? (() => {});
  const now = Date.now;
  const newId = () => randomBytes(9).toString('base64url');

  /** Who a Jellyfin sign-in belongs to. Throws 'busy' when Jellyfin can't say. */
  async function whois(token: unknown): Promise<User | null> {
    if (typeof token !== 'string' || !/^[\w-]{1,200}$/.test(token)) return null;
    const hit = known.get(token);
    if (hit && now() - hit.at < TOKEN_TTL) return hit.user;
    let r: Response;
    try {
      r = await fetch(`${o.jellyfin}/Users/Me`, { headers: { Authorization: `MediaBrowser Token="${token}"` }, signal: AbortSignal.timeout(8000) });
    } catch {
      throw new Error('busy');
    }
    if (r.status === 401 || r.status === 403) return null;
    if (!r.ok) throw new Error('busy');
    const u = (await r.json()) as { Id: string; Name: string };
    const user = { id: u.Id, name: u.Name };
    if (known.size > 1000) known.clear();
    known.set(token, { user, at: now() });
    return user;
  }

  /** Codes are short, so stop anyone from trying them all. */
  function find(code: unknown, user: User): Room | undefined | 'limit' {
    const g = guesses.get(user.id);
    if (g && now() - g.at < 60_000 && g.n >= 10) return 'limit';
    const room = rooms.get(String(code));
    if (room) return room;
    if (g && now() - g.at < 60_000) g.n++;
    else guesses.set(user.id, { n: 1, at: now() });
    return undefined;
  }

  const who = (name: string) => name.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 40);
  const send = (c: Conn, m: ServerMsg) => c.ws.readyState === 1 && c.ws.send(JSON.stringify(m));
  const refuse = (c: Conn, code: ErrorCode) => {
    send(c, { t: 'error', code });
    c.ws.close(1000);
  };
  const deliver = (code: string) => (m: ServerMsg, to?: string) => {
    const text = JSON.stringify(m);
    for (const c of conns) if (c.room?.info.code === code && c.member && (!to || c.member === to) && c.ws.readyState === 1) c.ws.send(text);
  };

  function open(user: User, start: { item: string; pos: number; startsAt?: number }) {
    let code: string;
    do code = String(randomInt(100_000, 1_000_000));
    while (rooms.has(code));
    const room = new Room(code, { user: user.id, name: user.name }, start, now, newId, deliver(code));
    rooms.set(code, room);
    log(`party ${code} ${start.startsAt ? 'planned' : 'started'}`);
    return room;
  }

  /** A party can also begin with nothing picked. */
  const okItem = (s: unknown): s is string => typeof s === 'string' && /^[\w-]{0,64}$/.test(s);

  async function hello(c: Conn, m: Hello) {
    if (m.v !== PROTOCOL) return refuse(c, 'version');
    let user: User | null;
    try {
      user = await whois(m.token);
    } catch {
      return refuse(c, 'busy');
    }
    if (c.ws.readyState !== 1) return;
    if (!user) return refuse(c, 'auth');
    let room: Room;
    if (m.create) {
      if (!okItem(m.create.item)) return refuse(c, 'gone');
      if (rooms.size >= ROOMS_MAX) return refuse(c, 'limit');
      room = open(user, { item: m.create.item, pos: m.create.pos });
    } else {
      const r = find(m.code, user);
      if (r === 'limit') return refuse(c, 'limit');
      if (!r) return refuse(c, 'gone');
      room = r;
    }
    const device: Device = m.device === 'tv' || m.device === 'phone' ? m.device : 'computer';
    const back = m.member && typeof m.member.id === 'string' && typeof m.member.key === 'string' ? m.member : undefined;
    const at = Number(m.at) || 0;
    if (back && [...conns].some((x) => x !== c && x.room === room && x.member === back.id && x.begun > at && at)) return c.ws.close(1000);
    c.begun = at;
    const r = room.join({ user: user.id, name: user.name, device, watching: m.watching === true }, back);
    if ('error' in r) return refuse(c, r.error);
    for (const x of conns) {
      if (x === c || x.member !== r.id || x.room !== room) continue;
      // the same device again: the old connection is dead, or the page was opened twice
      x.member = undefined;
      refuse(x, 'replaced');
    }
    c.room = room;
    c.member = r.id;
    const why = typeof m.why === 'string' ? m.why.replace(/[^\w .]/g, '').slice(0, 60) : '';
    log(`${room.info.code}: ${who(user.name)} on a ${device} ${why ? `is back (${why})` : 'connected'}`);
    send(c, r.welcome);
    uplinks(room);
  }

  function receive(c: Conn, raw: string) {
    const t = now();
    c.heard = t;
    c.tokens = Math.min(40, c.tokens + ((t - c.refilled) / 1000) * 15);
    c.talk = Math.min(8, c.talk + ((t - c.refilled) / 1000) * 2);
    c.signals = Math.min(200, c.signals + ((t - c.refilled) / 1000) * 20);
    c.refilled = t;
    let m: ClientMsg;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (!m || typeof m !== 'object') return;
    const purse = m.t === 'signal' ? 'signals' : 'tokens';
    if (c[purse] < 1) return;
    c[purse]--;
    const { room, member } = c;
    if (m.t === 'ping') {
      send(c, { t: 'pong', c: m.c, s: t });
      if (room && member) room.rtt(member, m.rtt);
      return;
    }
    if (m.t === 'hello') {
      if (!greeted.has(c)) {
        greeted.add(c);
        hello(c, m).catch(() => refuse(c, 'busy'));
      }
      return;
    }
    if (!room || !member) return;
    if (m.t === 'chat' || m.t === 'react') {
      if (c.talk < 1) return;
      c.talk--;
    }
    switch (m.t) {
      case 'status':
        return room.status(member, m.s, m.epoch, m.pos);
      case 'watching':
        return room.watching(member, !!m.on);
      case 'chat':
        return room.chat(member, m.text);
      case 'react':
        return room.react(member, m.e);
      case 'settings':
        return room.settings(member, m);
      case 'host':
        return room.setHost(member, m.user);
      case 'kick': {
        const gone = room.kick(member, m.user);
        for (const x of conns) if (x.room === room && x.member && gone.includes(x.member)) x.ws.close(1000);
        return;
      }
      case 'queue-add':
        return room.queueAdd(member, m.items, m.first);
      case 'queue-remove':
        return room.queueRemove(member, m.id);
      case 'queue-move':
        return room.queueMove(member, m.id, m.to);
      case 'voice':
        room.voice(member, m.sid, m.muted, m.cam);
        return uplinks(room);
      case 'direct':
        c.direct = new Set(Array.isArray(m.from) ? m.from.slice(0, 50).map(String) : []);
        return uplinks(room);
      case 'signal': {
        const { voice } = room.people.get(member) ?? {};
        for (const x of conns) if (voice && x.room === room && x.member === m.to) send(x, { t: 'signal', from: member, sid: voice.sid, data: m.data });
        return;
      }
      case 'heard':
        if (Number.isFinite(m.n)) c.sound.heard = Math.min(m.n, c.sound.out);
        return;
      case 'leave':
        c.member = undefined;
        room.leave(member);
        uplinks(room);
        return c.ws.close(1000);
      case 'end':
        room.end(member);
        if (room.over) close(room);
        return;
      default:
        return room.command(member, m);
    }
  }
  const greeted = new WeakSet<Conn>();

  // ---------- voice that can't go directly between two people ----------
  const inVoice = (c: Conn) => (c.socket && c.member && c.room?.people.get(c.member)?.voice) || undefined;
  const listens = (x: Conn, to: Conn) => x !== to && x.room === to.room && !x.direct.has(to.member!) && !!inVoice(x);
  /** Tell everyone whether their sound is needed here, so it isn't sent for nothing. */
  function uplinks(room: Room) {
    for (const c of conns) {
      if (c.room !== room) continue;
      const on = !!inVoice(c) && [...conns].some((x) => listens(x, c));
      if (on !== c.uplink) send(c, { t: 'uplink', on: (c.uplink = on) });
    }
  }
  function sound(c: Conn, frame: Buffer) {
    const t = now();
    c.heard = t;
    c.frames = Math.min(50, c.frames + ((t - c.framed) / 1000) * 30);
    c.framed = t;
    c.sound.in += frame.length;
    if (c.sound.in - c.sound.told > SOUND_ACK) send(c, { t: 'heard', n: (c.sound.told = c.sound.in) });
    const voice = inVoice(c);
    if (c.frames < 1 || !voice || voice.muted || frame.length > VOICE_FRAME_MAX || c.member!.length !== VOICE_ID) return;
    c.frames--;
    const out = Buffer.concat([Buffer.from(c.member!, 'latin1'), frame]);
    const talkers = Math.max(1, [...c.room!.people.values()].filter((p) => p.voice).length - 1);
    for (const x of conns) {
      if (!listens(x, c) || x.socket!.readyState !== 1 || x.socket!.bufferedAmount > VOICE_BACKLOG) continue;
      // older pages confirm nothing
      if (x.sound.heard >= 0 && x.sound.out - x.sound.heard > SOUND_BEHIND * talkers) continue;
      x.sound.out += out.length;
      x.socket!.send(out);
    }
  }

  function close(room: Room) {
    rooms.delete(room.info.code);
    forgotten = true;
    log(`party ${room.info.code} over`);
    for (const x of conns) {
      if (x.room !== room) continue;
      x.member = undefined;
      x.ws.close(1000);
    }
  }

  wss.on('connection', (ws: WebSocket) => {
    const c = add(ws);
    c.socket = ws;
    ws.on('message', (d, binary) => (binary ? sound(c, d as Buffer) : accept(c, String(d))));
    ws.on('error', () => {});
    ws.on('pong', () => (c.heard = now()));
    ws.on('close', (code) => {
      if (c.room && c.member) log(`${c.room.info.code}: ${who(c.room.people.get(c.member)?.name ?? '?')} lost the connection (${c.why ?? `closed with ${code}`}, round trip ${Math.round(c.room.people.get(c.member)?.rtt ?? 0)} ms)`);
      gone(c);
    });
  });
  function add(ws: Pipe) {
    const c: Conn = { ws, heard: now(), tokens: 40, talk: 8, signals: 200, frames: 50, framed: now(), refilled: now(), direct: new Set(), sound: { in: 0, told: 0, out: 0, heard: -1 }, begun: 0, uplink: false };
    conns.add(c);
    return c;
  }
  function accept(c: Conn, raw: string) {
    try {
      receive(c, raw);
    } catch (e) {
      log(`message failed: ${e instanceof Error ? e.message : e}`);
    }
  }
  function gone(c: Conn) {
    conns.delete(c);
    if (!c.room || !c.member) return;
    c.room.drop(c.member);
    uplinks(c.room);
  }

  /**
   * POST /watch-party/line { line?, wait?, messages } passes messages on. Without `line` it opens a new one. With
   * `wait` the answer is what the party has to say, as soon as there is something; without, it comes at once and empty.
   */
  function onLine(req: http.IncomingMessage, res: http.ServerResponse) {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (d: string) => {
      raw += d;
      if (raw.length > 16_384) req.destroy();
    });
    req.on('end', () => {
      let b: { line?: unknown; wait?: unknown; messages?: unknown };
      try {
        b = JSON.parse(raw) ?? {};
      } catch {
        return reply(res, 400, '{}');
      }
      let l = lines.get(String(b.line));
      if (!l) {
        // the service restarted, or the device was silent for too long: it has to say hello again
        if (b.line) return reply(res, 410, '{}');
        if (conns.size >= SOCKETS_MAX) return reply(res, 503, '{}');
        const id = randomBytes(18).toString('base64url');
        const line: Line = new Line(id, () => gone(conn));
        const conn = add(line);
        l = { line, conn };
        lines.set(id, l);
      }
      const { line, conn } = l;
      conn.heard = now();
      if (Array.isArray(b.messages)) for (const m of b.messages.slice(0, 40)) if (line.readyState === 1) accept(conn, JSON.stringify(m));
      if (b.wait) line.hold(res);
      else reply(res, 200, '{}');
    });
  }

  // ---------- keeping parties across restarts ----------
  let forgotten = false;
  function save() {
    if (!o.file || (!forgotten && ![...rooms.values()].some((r) => r.dirty))) return;
    try {
      writeFileSync(`${o.file}.new`, JSON.stringify([...rooms.values()].map((r) => r.save())));
      renameSync(`${o.file}.new`, o.file);
      forgotten = false;
      for (const r of rooms.values()) r.dirty = false;
    } catch (e) {
      log(`could not save parties: ${e instanceof Error ? e.message : e}`);
    }
  }
  if (o.file) {
    try {
      mkdirSync(dirname(o.file), { recursive: true });
      for (const s of JSON.parse(readFileSync(o.file, 'utf8')) as Saved[]) {
        const { code } = s.info;
        rooms.set(code, new Room(code, { user: s.owner, name: '' }, s.state, now, newId, deliver(code), s));
      }
      if (rooms.size) log(`${rooms.size} parties carried over`);
    } catch {
      /* first start, or an unreadable file: begin empty */
    }
  }

  const fast = setInterval(() => {
    for (const r of rooms.values()) r.tick();
  }, 250);
  const slow = setInterval(() => {
    const t = now();
    for (const c of conns) {
      if (t - c.heard > SILENCE) {
        c.why = 'silent for 20 s';
        c.ws.terminate();
      } else if (c.socket?.readyState === 1) {
        // browsers slow pages down that are out of sight, but still answer this by themselves, and the page sees we are here
        c.socket.ping();
        send(c, { t: 'beat' });
      }
    }
    // closed lines stay a little longer, so the device can still pick up why
    for (const [id, l] of lines) if (l.line.readyState !== 1 && t - l.conn.heard > SILENCE) lines.delete(id);
    for (const r of rooms.values()) if (r.emptySince && t - Math.max(r.emptySince, r.info.startsAt ?? 0) > EMPTY_FOR) close(r);
    for (const [k, g] of guesses) if (t - g.at > 60_000) guesses.delete(k);
    save();
  }, 2000);

  /** Answers /watch-party/ requests; false when the path is not ours. */
  function handle(req: http.IncomingMessage, res: http.ServerResponse): boolean {
    const path = (req.url ?? '').split('?')[0];
    if (!path.startsWith('/watch-party/')) return false;
    const answer = (status: number, body: unknown) => reply(res, status, JSON.stringify(body));
    // devices on a line also set their clock by this
    if (path === '/watch-party/health') return answer(200, { ok: true, now: now() }), true;
    if (path === '/watch-party/line' && req.method === 'POST') return onLine(req, res), true;
    const [, code, what] = path.match(/^\/watch-party\/room\/(\d{6})(?:\/(going|time))?$/) ?? [];
    if (!code && path !== '/watch-party/mine' && path !== '/watch-party/plan') return answer(404, {}), true;
    // read it all first: the connection is only good for the next request once this one is taken in
    body(req)
      .then(async (b) => {
        const user = await whois(req.headers.authorization?.match(/Token="([^"]*)"/)?.[1]);
        if (!user) return answer(401, {});
        const mine = [...rooms.values()].filter((r) => r.seen[user.id]);
        if (path === '/watch-party/mine') return answer(200, mine.filter((r) => r.online().length || r.info.startsAt).map((r) => r.summary(user.id)));
        const at = b.at as number;
        const okTime = Number.isFinite(at) && at > now() - 60_000 && at < now() + PLAN_AHEAD;
        if (path === '/watch-party/plan') {
          if (req.method !== 'POST') return answer(405, {});
          if (!okTime || !okItem(b.item)) return answer(400, {});
          if (rooms.size >= ROOMS_MAX || mine.filter((r) => r.info.startsAt && r.info.host === user.id).length >= PLANS_MAX) return answer(409, {});
          return answer(200, open(user, { item: b.item, pos: 0, startsAt: at }).summary(user.id));
        }
        const r = find(code, user);
        if (r === 'limit') return answer(429, {});
        if (!r || r.banned.has(user.id)) return answer(404, {});
        const host = r.info.host === user.id;
        if (req.method === 'POST' && what === 'going') {
          if (b.coming === true && Object.keys(r.going).length >= 100) return answer(409, {});
          r.rsvp({ user: user.id, name: user.name }, b.coming === true);
        } else if (req.method === 'POST' && what === 'time') {
          if (!host) return answer(403, {});
          if (!okTime) return answer(400, {});
          if (!r.reschedule(at)) return answer(409, {});
        } else if (req.method === 'DELETE' && !what) {
          // a party that is running is ended from the inside
          if (!host || !r.info.startsAt) return answer(403, {});
          r.cancel();
          close(r);
          return answer(200, {});
        } else if (req.method !== 'GET' || what) return answer(405, {});
        return answer(200, r.summary(user.id));
      })
      .catch(() => answer(503, {}));
    return true;
  }
  /** The JSON object that was sent along, or an empty one. */
  async function body(req: http.IncomingMessage): Promise<Record<string, unknown>> {
    let raw = '';
    for await (const d of req) if ((raw += d).length > 4096) return {};
    try {
      const b = JSON.parse(raw);
      return b && typeof b === 'object' ? b : {};
    } catch {
      return {};
    }
  }
  function upgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer) {
    if ((req.url ?? '').split('?')[0] !== '/watch-party/socket' || conns.size >= SOCKETS_MAX) return void socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  }

  return {
    handle,
    upgrade,
    rooms,
    /** Cut every connection without a goodbye, as a network failure would. For tests. */
    cut: () => conns.forEach((c) => c.ws.terminate()),
    stop() {
      clearInterval(fast);
      clearInterval(slow);
      save();
      conns.forEach((c) => c.ws.terminate());
    },
  };
}
