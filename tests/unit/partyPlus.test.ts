import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as path } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createHub } from '../../party/hub';
import type { ServerMsg, PartySummary } from '../../party/protocol';
import { Room } from '../../party/room';

// Queue, planned parties and voice

let t = 1_000_000;
let n = 0;
let sent: { m: ServerMsg; to?: string }[] = [];
const make = (startsAt?: number, saved?: ReturnType<Room['save']>) => new Room('123456', { user: 'ann', name: 'Ann' }, { item: 'm1', pos: 0, startsAt }, () => t, () => `id${++n}`, (m, to) => void sent.push({ m, to }), saved);
const join = (room: Room, user: string, watching = true) => {
  const r = room.join({ user, name: user, device: 'computer', watching });
  if ('error' in r) throw new Error(r.error);
  return r.id;
};
const run = (room: Room, ms: number) => {
  for (const end = t + ms; t < end; t += 250) room.tick();
};
const events = (r: Room) => r.log.map((e) => e.ev);

describe('queue', () => {
  let room: Room;
  let ann: string;
  let bob: string;
  const items = () => room.queue.map((e) => e.item);
  beforeEach(() => {
    room = make();
    ann = join(room, 'ann');
    bob = join(room, 'bob');
  });

  it('takes what comes next from the front, once, and stops when it is empty', () => {
    room.queueAdd(bob, ['m2', 'm3'], false);
    room.queueAdd(ann, ['m4', 5, '../x'], true);
    expect(items()).toEqual(['m4', 'm2', 'm3']);
    room.command(ann, { t: 'play' });
    run(room, 60_000);
    const pos = (t - room.state.at) / 1000;
    room.command(ann, { t: 'ended', item: 'm1', pos });
    room.command(bob, { t: 'ended', item: 'm1', pos });
    expect(room.state).toMatchObject({ item: 'm4', pos: 0, phase: 'waiting' });
    expect(items()).toEqual(['m2', 'm3']);
    const id = room.queue[1].id;
    room.command(ann, { t: 'next', id });
    room.command(bob, { t: 'next', id });
    expect(room.state.item).toBe('m3');
    expect(items()).toEqual(['m2']);
    room.command(ann, { t: 'item', item: 'm2', from: 'm3' });
    expect(items()).toEqual([]);
  });

  it('the same title twice in a row plays twice', () => {
    room.queueAdd(bob, ['m1', 'm1'], false);
    room.command(ann, { t: 'play' });
    run(room, 60_000);
    const pos = (t - room.state.at) / 1000;
    room.command(ann, { t: 'ended', item: 'm1', pos });
    room.command(bob, { t: 'ended', item: 'm1', pos });
    expect(items()).toEqual(['m1']);
  });

  it('with host-only controls, guests add at the end and touch only their own', () => {
    room.settings(ann, { hostOnly: true });
    room.queueAdd(ann, ['m2'], false);
    room.queueAdd(bob, ['m3'], true);
    expect(items()).toEqual(['m2', 'm3']);
    const [a, b] = room.queue;
    room.queueMove(bob, b.id, 0);
    room.queueRemove(bob, a.id);
    room.command(bob, { t: 'next', id: a.id });
    expect(items()).toEqual(['m2', 'm3']);
    room.queueRemove(bob, b.id);
    expect(items()).toEqual(['m2']);
  });

  it('has a limit, survives a restart, and an older file without a queue loads', () => {
    room.queueAdd(ann, Array.from({ length: 80 }, (_, i) => `x${i}`), false);
    expect(room.queue).toHaveLength(50);
    const saved = JSON.parse(JSON.stringify(room.save()));
    expect(make(undefined, saved).queue).toHaveLength(50);
    delete saved.queue;
    delete saved.going;
    expect(make(undefined, saved).queue).toEqual([]);
  });
});

describe('nothing picked yet', () => {
  const lobby = (startsAt?: number) => new Room('123456', { user: 'ann', name: 'Ann' }, { item: '', pos: 0, startsAt }, () => t, () => `id${++n}`, () => {});
  it('has nothing to play until something is picked, which then waits for everyone, paused', () => {
    const room = lobby();
    const ann = join(room, 'ann', false);
    const bob = join(room, 'bob', false);
    for (const c of [{ t: 'play' }, { t: 'seek', pos: 5 }, { t: 'ended', item: '', pos: 0 }] as const) room.command(ann, c);
    expect(room.state).toMatchObject({ item: '', phase: 'paused', started: false, epoch: 1 });
    room.queueAdd(bob, ['m2', 'm3'], false);
    room.command(ann, { t: 'next', id: room.queue[1].id });
    expect(room.state).toMatchObject({ item: 'm3', phase: 'paused', started: false });
    expect(room.queue.map((e) => e.item)).toEqual(['m2']);
    room.watching(ann, true);
    room.watching(bob, true);
    room.status(ann, 'ready', room.state.epoch, 0);
    room.command(ann, { t: 'play' });
    expect(room.state).toMatchObject({ phase: 'waiting', waitingFor: [bob] });
    room.status(bob, 'ready', room.state.epoch, 0);
    expect(room.state.phase).toBe('playing');
  });
  it('a planned one becomes a normal lobby when its time comes', () => {
    const room = lobby(t + 60_000);
    join(room, 'ann', false);
    run(room, 61_000);
    expect(room.info.startsAt).toBeUndefined();
    expect(room.state).toMatchObject({ item: '', phase: 'paused' });
  });
});

describe('planned', () => {
  const HOUR = 3_600_000;
  it('starts by itself when the host is there; only the host can start it sooner', () => {
    const room = make(t + HOUR);
    const bob = join(room, 'bob');
    room.command(bob, { t: 'play' });
    expect(room.state.phase).toBe('paused');
    const ann = join(room, 'ann');
    for (const id of [ann, bob]) room.status(id, 'ready', room.state.epoch, 0);
    run(room, HOUR - 1000);
    expect(room.state.phase).toBe('paused');
    run(room, 2000);
    expect(room.state).toMatchObject({ phase: 'playing', started: true });
    expect(room.info.startsAt).toBeUndefined();
    expect(events(room).filter((e) => e === 'auto')).toHaveLength(1);
  });
  it('waits for a late host, but not forever', () => {
    const room = make(t + HOUR);
    const bob = join(room, 'bob');
    run(room, HOUR + 60_000);
    expect(room.state.phase).toBe('paused');
    room.command(bob, { t: 'play' }); // its time has come, so a guest may
    expect(room.info.startsAt).toBeUndefined();

    const other = make(t + HOUR);
    join(other, 'bob');
    run(other, HOUR + 12 * 60_000);
    expect(other.info).toMatchObject({ host: 'bob' });
    expect(other.info.startsAt).toBeUndefined();
  });
  it('stays the plan of a host who looks in early and leaves', () => {
    const room = make(t + HOUR);
    const ann = join(room, 'ann');
    join(room, 'bob');
    room.leave(ann);
    run(room, 5 * 60_000);
    expect(room.info.host).toBe('ann');
  });
  it('changing the title before the start does not start it', () => {
    const room = make(t + HOUR);
    const ann = join(room, 'ann');
    room.command(ann, { t: 'item', item: 'm2', from: 'm1' });
    room.status(ann, 'ready', room.state.epoch, 0);
    expect(room.state).toMatchObject({ item: 'm2', phase: 'paused', started: false });
  });
});

describe('over the network', () => {
  let server: http.Server;
  let hub: ReturnType<typeof createHub>;
  let base = '';
  let dir = '';
  const begin = () => (hub = createHub({ jellyfin: base, file: path(dir, 'p.json') }));
  beforeEach(async () => {
    dir = mkdtempSync(path(tmpdir(), 'party-'));
    server = http.createServer((req, res) => {
      if (hub.handle(req, res)) return;
      const name = req.headers.authorization?.match(/Token="t-(\w+)"/)?.[1];
      res.writeHead(name ? 200 : 401, { 'Content-Type': 'application/json' }).end(JSON.stringify({ Id: name, Name: name }));
    });
    server.on('upgrade', (q, s, h) => hub.upgrade(q, s, h));
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    begin();
  });
  afterEach(() => {
    hub.stop();
    server.closeAllConnections();
    server.close();
    rmSync(dir, { recursive: true });
  });
  const ask = async (who: string, method: string, p: string, body?: object) => {
    const r = await fetch(`${base}/watch-party/${p}`, { method, headers: { Authorization: `MediaBrowser Token="t-${who}"` }, body: body && JSON.stringify(body) });
    return { status: r.status, json: (await r.json()) as PartySummary & PartySummary[] };
  };

  it('plans, answers, moves, survives a restart and cancels', async () => {
    const at = Date.now() + 3 * 3_600_000;
    for (const bad of [{ item: 'm1' }, { item: 'm1', at: 5 }, { item: '../', at }, { item: 'm1', at: 'soon' }]) expect((await ask('ann', 'POST', 'plan', bad)).status).toBe(400);
    const { json: p } = await ask('ann', 'POST', 'plan', { item: 'm1', at });
    expect(p).toMatchObject({ item: 'm1', startsAt: at, going: ['ann'], yours: true, coming: true });
    expect((await ask('bob', 'GET', 'mine')).json).toEqual([]);
    expect((await ask('bob', 'POST', `room/${p.code}/going`, { coming: true })).json).toMatchObject({ going: ['ann', 'bob'], coming: true, yours: false });
    expect((await ask('bob', 'POST', `room/${p.code}/time`, { at })).status).toBe(403);
    expect((await ask('bob', 'DELETE', `room/${p.code}`)).status).toBe(403);
    expect((await ask('ann', 'POST', `room/${p.code}/time`, { at: at + 60_000 })).json.startsAt).toBe(at + 60_000);
    hub.stop();
    begin();
    expect((await ask('bob', 'GET', 'mine')).json).toMatchObject([{ code: p.code, going: ['ann', 'bob'], startsAt: at + 60_000 }]);
    await ask('bob', 'POST', `room/${p.code}/going`, { coming: false });
    expect((await ask('bob', 'GET', 'mine')).json).toEqual([]);
    expect((await ask('ann', 'DELETE', `room/${p.code}`)).status).toBe(200);
    expect((await ask('ann', 'GET', `room/${p.code}`)).status).toBe(404);
    for (let i = 0; i < 10; i++) await ask('ann', 'POST', 'plan', { item: 'm1', at });
    expect((await ask('ann', 'POST', 'plan', { item: 'm1', at })).status).toBe(409);
  });

  class Someone {
    ws: WebSocket;
    got: ServerMsg[] = [];
    sound: Buffer[] = [];
    constructor(name: string, code?: string) {
      this.ws = new WebSocket(`${base.replace('http', 'ws')}/watch-party/socket`);
      this.ws.on('message', (d, binary) => void (binary ? this.sound.push(d as Buffer) : this.got.push(JSON.parse(String(d)))));
      this.ws.on('open', () => this.say({ t: 'hello', v: 1, token: `t-${name}`, device: 'computer', watching: false, ...(code ? { code } : { create: { item: 'm1', pos: 0 } }) }));
    }
    say = (m: object) => this.ws.send(JSON.stringify(m));
    last = <T extends ServerMsg['t']>(k: T) => this.got.filter((m): m is Extract<ServerMsg, { t: T }> => m.t === k).at(-1);
    until = async <T extends ServerMsg['t']>(k: T) => {
      await expect.poll(() => this.last(k)).toBeTruthy();
      return this.last(k)!;
    };
  }

  it('leaves sound out for someone whose network is behind, and goes on when it has caught up', async () => {
    const ann = new Someone('ann');
    const { info } = await ann.until('welcome');
    const bob = new Someone('bob', info.code);
    await bob.until('welcome');
    ann.say({ t: 'voice', sid: 'a1' });
    bob.say({ t: 'voice', sid: 'b1' });
    await expect.poll(() => ann.last('uplink')?.on).toBe(true);
    bob.say({ t: 'heard', n: 0 }); // confirms, but receives nothing for now
    const talk = () => {
      for (let i = 0; i < 20; i++) ann.ws.send(Buffer.alloc(988));
    };
    const bytes = () => bob.sound.reduce((n, b) => n + b.length, 0);
    talk();
    await expect.poll(bytes).toBe(20_000);
    talk();
    await expect.poll(bytes).toBe(25_000);
    await expect.poll(() => ann.last('heard')?.n).toBeGreaterThan(30_000);
    expect(bytes()).toBe(25_000);
    bob.say({ t: 'heard', n: 25_000 });
    bob.say({ t: 'ping', c: 1 });
    await bob.until('pong');
    await new Promise((r) => setTimeout(r, 800)); // as many frames a second as one person talking makes
    talk();
    await expect.poll(bytes).toBeGreaterThan(35_000);
  });

  it('an attempt that was stuck on the way does not replace a newer connection', async () => {
    const ann = new Someone('ann');
    const { info, me, key } = await ann.until('welcome');
    const again = async (at: number) => {
      const ws = new WebSocket(`${base.replace('http', 'ws')}/watch-party/socket`);
      const got: string[] = [];
      ws.on('message', (d) => void got.push(JSON.parse(String(d)).t));
      await new Promise((r) => ws.on('open', r));
      ws.send(JSON.stringify({ t: 'hello', v: 1, token: 't-ann', device: 'computer', watching: false, code: info.code, member: { id: me, key }, at }));
      return { ws, got };
    };
    const fresh = await again(2000);
    await expect.poll(() => fresh.got).toContain('welcome');
    const stuck = await again(1000);
    await expect.poll(() => stuck.ws.readyState).toBe(3);
    expect(stuck.got).not.toContain('welcome');
    expect(fresh.ws.readyState).toBe(1);
    const newer = await again(3000);
    await expect.poll(() => newer.got).toContain('welcome');
    await expect.poll(() => fresh.ws.readyState).toBe(3);
  });

  it('passes on sound only to those in the voice chat who have no direct connection', async () => {
    const ann = new Someone('ann');
    const { info, me } = await ann.until('welcome');
    const [bob, cat, dan] = ['bob', 'cat', 'dan'].map((x) => new Someone(x, info.code));
    for (const x of [bob, cat, dan]) await x.until('welcome');
    const frame = Buffer.from([1, 2, 3, 4, 5]);
    ann.ws.send(frame); // not in the voice chat yet
    ann.say({ t: 'voice', sid: 'a1' });
    bob.say({ t: 'voice', sid: 'b1' });
    cat.say({ t: 'voice', sid: 'c1' });
    await expect.poll(() => ann.last('uplink')?.on).toBe(true);
    cat.say({ t: 'direct', from: [me] });
    cat.say({ t: 'ping', c: 1 });
    await cat.until('pong');
    ann.ws.send(frame);
    ann.ws.send(Buffer.alloc(5000));
    await expect.poll(() => bob.sound.length).toBe(1);
    expect(bob.sound[0].subarray(0, 12).toString()).toBe(me);
    expect(bob.sound[0].subarray(12)).toEqual(frame);
    bob.say({ t: 'direct', from: [me] });
    await expect.poll(() => ann.last('uplink')?.on).toBe(false);
    expect([cat.sound.length, dan.sound.length, ann.sound.length]).toEqual([0, 0, 0]);

    // signals reach the one they are for
    ann.say({ t: 'signal', to: bob.last('welcome')!.me, data: { x: 1 } });
    expect(await bob.until('signal')).toMatchObject({ from: me, sid: 'a1', data: { x: 1 } });
    expect(cat.last('signal')).toBeUndefined();

    // the same person on another device takes over
    const phone = new Someone('ann', info.code);
    await phone.until('welcome');
    bob.say({ t: 'voice', sid: 'b1', cam: true });
    await expect.poll(() => ann.last('members')!.members.find((m) => m.user === 'bob')!.voice).toEqual({ sid: 'b1', muted: false, cam: true });
    phone.say({ t: 'voice', sid: 'a2' });
    await expect.poll(() => bob.last('members')!.members.filter((m) => m.user === 'ann' && m.voice).map((m) => m.voice!.sid)).toEqual(['a2']);
    for (const x of [ann, bob, cat, dan, phone]) x.ws.close();
  });

  it('is full at eight', async () => {
    const ann = new Someone('ann');
    const { info } = await ann.until('welcome');
    const all = [ann];
    for (let i = 0; i < 8; i++) all.push(new Someone(`u${i}`, info.code));
    for (const x of all) {
      await x.until('welcome');
      x.say({ t: 'voice', sid: 's' });
      if (x !== all[8]) await expect.poll(() => x.last('members')!.members.filter((m) => m.voice).length).toBe(all.indexOf(x) + 1);
    }
    await all[8].until('voice-full');
    for (const x of all) x.ws.close();
  });
});
