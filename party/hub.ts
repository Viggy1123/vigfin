import { randomBytes, randomInt } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type http from 'node:http';
import { dirname } from 'node:path';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { PROTOCOL, type ClientMsg, type Device, type ErrorCode, type Hello, type PartySummary, type ServerMsg } from './protocol';
import { Room, type Saved } from './room';

const ROOMS_MAX = 100;
const SOCKETS_MAX = 500;
/** Apps ping every few seconds, so this much silence means the connection is dead even if nobody said so. */
const SILENCE = 20_000;
const EMPTY_FOR = 60 * 60_000;
const TOKEN_TTL = 5 * 60_000;

interface User {
  id: string;
  name: string;
}
interface Conn {
  ws: WebSocket;
  heard: number;
  room?: Room;
  member?: string;
  /** Messages allowed right now; refills with time, so nobody can flood the others. */
  tokens: number;
  talk: number;
  refilled: number;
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
  const known = new Map<string, { user: User; at: number }>();
  const guesses = new Map<string, { n: number; at: number }>();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8192 });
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

  const send = (c: Conn, m: ServerMsg) => c.ws.readyState === 1 && c.ws.send(JSON.stringify(m));
  const refuse = (c: Conn, code: ErrorCode) => {
    send(c, { t: 'error', code });
    c.ws.close(1000);
  };
  const deliver = (code: string) => (m: ServerMsg, to?: string) => {
    const text = JSON.stringify(m);
    for (const c of conns) if (c.room?.info.code === code && c.member && (!to || c.member === to) && c.ws.readyState === 1) c.ws.send(text);
  };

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
      if (typeof m.create.item !== 'string' || !/^[\w-]{1,64}$/.test(m.create.item)) return refuse(c, 'gone');
      if (rooms.size >= ROOMS_MAX) return refuse(c, 'limit');
      let code: string;
      do code = String(randomInt(100_000, 1_000_000));
      while (rooms.has(code));
      room = new Room(code, { user: user.id, name: user.name }, m.create, now, newId, deliver(code));
      rooms.set(code, room);
      log(`party ${code} started`);
    } else {
      const r = find(m.code, user);
      if (r === 'limit') return refuse(c, 'limit');
      if (!r) return refuse(c, 'gone');
      room = r;
    }
    const device: Device = m.device === 'tv' || m.device === 'phone' ? m.device : 'computer';
    const back = m.member && typeof m.member.id === 'string' && typeof m.member.key === 'string' ? m.member : undefined;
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
    send(c, r.welcome);
  }

  function receive(c: Conn, raw: string) {
    const t = now();
    c.heard = t;
    c.tokens = Math.min(40, c.tokens + ((t - c.refilled) / 1000) * 15);
    c.talk = Math.min(8, c.talk + ((t - c.refilled) / 1000) * 2);
    c.refilled = t;
    if (c.tokens < 1) return;
    c.tokens--;
    let m: ClientMsg;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (!m || typeof m !== 'object') return;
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
      case 'leave':
        c.member = undefined;
        room.leave(member);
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
    const c: Conn = { ws, heard: now(), tokens: 40, talk: 8, refilled: now() };
    conns.add(c);
    ws.on('message', (d) => {
      try {
        receive(c, String(d));
      } catch (e) {
        log(`message failed: ${e instanceof Error ? e.message : e}`);
      }
    });
    ws.on('error', () => {});
    ws.on('close', () => {
      conns.delete(c);
      if (c.room && c.member) c.room.drop(c.member);
    });
  });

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
    for (const c of conns) if (t - c.heard > SILENCE) c.ws.terminate();
    for (const r of rooms.values()) if (r.emptySince && t - r.emptySince > EMPTY_FOR) close(r);
    for (const [k, g] of guesses) if (t - g.at > 60_000) guesses.delete(k);
    save();
  }, 2000);

  /** Answers /watch-party/ requests; false when the path is not ours. */
  function handle(req: http.IncomingMessage, res: http.ServerResponse): boolean {
    const path = (req.url ?? '').split('?')[0];
    if (!path.startsWith('/watch-party/')) return false;
    const answer = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    if (path === '/watch-party/health') return answer(200, { ok: true }), true;
    const code = path.match(/^\/watch-party\/room\/(\d{6})$/)?.[1];
    if (!code && path !== '/watch-party/mine') return answer(404, {}), true;
    whois(req.headers.authorization?.match(/Token="([^"]*)"/)?.[1]).then(
      (user) => {
        if (!user) return answer(401, {});
        if (code) {
          const r = find(code, user);
          if (r === 'limit') return answer(429, {});
          if (!r || r.banned.has(user.id)) return answer(404, {});
          return answer(200, r.summary());
        }
        const mine: PartySummary[] = [...rooms.values()].filter((r) => r.seen[user.id] && r.online().length).map((r) => r.summary());
        answer(200, mine);
      },
      () => answer(503, {}),
    );
    return true;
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
