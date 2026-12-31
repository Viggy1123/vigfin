import { beforeEach, describe, expect, it } from 'vitest';
import { positionAt, type PartyState, type ServerMsg, type Status } from '../../party/protocol';
import { Room } from '../../party/room';
import { PartyClock } from '../../src/lib/partyClock';
import { PartySync } from '../../src/lib/partySync';
import { clockFor, movieTime, setShift, shiftAt, watchShift } from '../../src/lib/movieClock';
import { isReaction } from '../../party/emoji';
import { CHOICES, place } from '../../src/lib/reactions';

let t = 1_000_000;
let room: Room;
let sent: { m: ServerMsg; to?: string }[] = [];
const run = (ms: number) => {
  for (const end = t + ms; t < end; ) {
    t += 250;
    room.tick();
  }
};
let n = 0;
const make = (saved?: ReturnType<Room['save']>) => new Room('123456', { user: 'ann', name: 'Ann' }, { item: 'm1', pos: 0 }, () => t, () => `id${++n}`, (m, to) => void sent.push({ m, to }), saved);
const join = (user: string, watching = true) => {
  const r = room.join({ user, name: user[0].toUpperCase() + user.slice(1), device: 'computer', watching });
  if ('error' in r) throw new Error(r.error);
  return r.id;
};
const say = (id: string, s: Status, pos = 0) => room.status(id, s, room.state.epoch, pos);
const at = () => positionAt(room.state, t);
const events = () => room.log.map((e) => e.ev ?? 'chat');

describe('party rules', () => {
  let ann: string;
  let bob: string;
  beforeEach(() => {
    sent = [];
    room = make();
    ann = join('ann');
    bob = join('bob');
  });
  const start = () => {
    say(ann, 'ready');
    say(bob, 'ready');
    room.command(ann, { t: 'play' });
    run(2000);
  };

  it('starts together, a moment from now, once everyone has loaded', () => {
    say(ann, 'ready');
    room.command(ann, { t: 'play' });
    expect(room.state).toMatchObject({ phase: 'waiting', waitingFor: [bob] });
    run(1000);
    say(bob, 'ready');
    expect(room.state.phase).toBe('playing');
    expect(room.state.at).toBeGreaterThan(t);
    const from = room.state.at;
    run(5000);
    expect(at()).toBeCloseTo((t - from) / 1000);
  });

  it('goes on without someone who never loads', () => {
    say(ann, 'ready');
    room.command(ann, { t: 'play' });
    run(16_000);
    expect(room.state.phase).toBe('playing');
    expect(events()).toContain('without');
  });

  it('does not wait for a locked phone, a blocked tab, a chat-only device or a dropped connection', () => {
    const cat = join('cat', false);
    const dan = join('dan');
    const eve = join('eve');
    say(ann, 'ready');
    say(bob, 'away');
    say(dan, 'blocked');
    room.drop(eve);
    room.command(cat, { t: 'play' });
    expect(room.state.phase).toBe('playing');
  });

  it('stops everyone where a buffering member ran dry, then continues', () => {
    start();
    run(60_000);
    const was = at();
    say(bob, 'buffering', was - 1.5);
    expect(room.state).toMatchObject({ phase: 'waiting', waitingFor: [ann, bob] });
    expect(room.state.pos).toBeCloseTo(was - 1.5, 2);
    say(ann, 'ready');
    run(3000);
    expect(room.state.phase).toBe('waiting');
    say(bob, 'ready');
    expect(room.state.phase).toBe('playing');
  });

  it('stops waiting for a connection that keeps failing', () => {
    start();
    for (let i = 0; i < 8; i++) {
      say(bob, 'buffering', at());
      say(ann, 'ready');
      say(bob, 'ready');
      run(5000);
    }
    say(bob, 'buffering', at());
    expect(room.state.phase).toBe('playing');
    expect(events()).toContain('slow');
  });

  it('ignores "ready" and "buffering" that were meant for an earlier moment', () => {
    start();
    const old = room.state.epoch;
    room.command(ann, { t: 'seek', pos: 500 });
    room.status(ann, 'ready', old, 0);
    room.status(bob, 'buffering', old, 0);
    expect(room.state).toMatchObject({ phase: 'waiting', pos: 500, waitingFor: [ann, bob] });
  });

  it('a newcomer does not stop a movie that is running', () => {
    start();
    join('cat');
    expect(room.state).toMatchObject({ phase: 'playing', waitingFor: [] });
  });

  it('counts "next episode" once when every player asks for it', () => {
    start();
    room.command(ann, { t: 'item', item: 'm2', from: 'm1' });
    room.command(bob, { t: 'item', item: 'm2', from: 'm1' });
    expect(room.state).toMatchObject({ item: 'm2', pos: 0, phase: 'waiting' });
    expect(events().filter((e) => e === 'item')).toHaveLength(1);
  });

  it('with host-only controls, puts a guest back in step instead of obeying', () => {
    room.settings(bob, { hostOnly: true });
    expect(room.info.hostOnly).toBe(false);
    room.settings(ann, { hostOnly: true });
    start();
    sent = [];
    room.command(bob, { t: 'pause', pos: 1 });
    expect(room.state.phase).toBe('playing');
    expect(sent).toEqual([{ m: { t: 'state', state: room.state }, to: bob }]);
  });

  it('refuses nonsense', () => {
    start();
    const before = room.state;
    room.command(ann, { t: 'seek', pos: NaN });
    room.command(ann, { t: 'seek', pos: -5 });
    room.command(ann, { t: 'rate', rate: 99 });
    room.command(ann, { t: 'item', item: '../x', from: 'm1' });
    room.command(ann, { t: 'pause', pos: 'x' as unknown as number });
    expect(room.state).toBe(before);
    room.chat(ann, { a: 1 });
    room.react(ann, '<img>');
    expect(events()).not.toContain('chat');
  });

  it('passes the host role on when the host is gone, and back when they return', () => {
    start();
    room.drop(ann);
    run(30_000);
    expect(room.info.host).toBe('ann');
    run(40_000);
    expect(room.info.host).toBe('bob');
    join('ann');
    expect(room.info.host).toBe('ann');
  });

  it('gives a dropped device its seat back, but not to someone else', () => {
    const r = room.join({ user: 'cat', name: 'Cat', device: 'phone', watching: true });
    if (!('id' in r) || r.welcome.t !== 'welcome') throw new Error();
    room.drop(r.id);
    const back = { id: r.id, key: r.welcome.key };
    expect(room.join({ user: 'bob', name: 'Bob', device: 'phone', watching: true }, back)).not.toMatchObject({ id: r.id });
    expect(room.join({ user: 'cat', name: 'Cat', device: 'phone', watching: true }, back)).toMatchObject({ id: r.id });
  });

  it('keeps a removed person out', () => {
    expect(room.kick(bob, 'ann')).toEqual([]);
    expect(room.kick(ann, 'bob')).toEqual([bob]);
    expect(room.join({ user: 'bob', name: 'Bob', device: 'computer', watching: true })).toEqual({ error: 'kicked' });
  });

  it('survives a restart in the middle of a movie', () => {
    start();
    run(10_000);
    const was = at();
    room = make(JSON.parse(JSON.stringify(room.save())));
    t += 4000;
    join('ann');
    expect(at()).toBeCloseTo(was + 4);
    expect(room.state.phase).toBe('playing');
  });
});

describe('party clock', () => {
  it('finds the server time through a wrong clock and an uneven connection', () => {
    let mono = 0;
    const c = new PartyClock(() => mono, () => 5_000_000 + mono);
    const server = () => 9_000_000 + mono;
    for (const [out, back] of [[400, 30], [25, 25], [20, 900], [30, 26], [300, 300]]) {
      const s = c.local();
      mono += out;
      const at = server();
      mono += back;
      c.add(s, at);
      mono += 3000;
    }
    expect(Math.abs(c.now() - server())).toBeLessThan(150);
  });
});

/** A <video> with a buffer, a start-up delay and its own idea of speed. */
class FakeVideo {
  paused = true;
  ended = false;
  seeking = false;
  readyState = 4;
  duration = 7200;
  playbackRate = 1;
  seeks = 0;
  stalled = false;
  latency = 0;
  private pos = 0;
  private wait = 0;
  buffered = { length: 1, start: () => 0, end: () => (this.stalled ? this.pos : this.pos + 30) };
  get currentTime() {
    return this.pos;
  }
  set currentTime(x: number) {
    this.pos = x;
    this.seeks++;
    this.wait = this.latency;
    if (this.latency) [this.seeking, this.readyState] = [true, 1];
  }
  play() {
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
  advance(ms: number) {
    if (this.wait > 0 && (this.wait -= ms) <= 0) [this.seeking, this.readyState] = [false, 4];
    if (!this.paused && this.readyState >= 3 && !this.stalled) this.pos += (ms / 1000) * this.playbackRate;
  }
}

describe('keeping a video in step', () => {
  let v: FakeVideo;
  let s: PartyState;
  let now: number;
  let online: boolean;
  let reports: string[];
  let commands: unknown[];
  let sync: PartySync;
  let nudge: boolean;
  beforeEach(() => {
    v = new FakeVideo();
    now = 100_000;
    online = nudge = true;
    reports = [];
    commands = [];
    s = { item: 'm1', phase: 'playing', pos: 100, at: now, rate: 1, epoch: 1, waitingFor: [], started: true };
    sync = new PartySync(
      { video: () => v as unknown as HTMLVideoElement, state: () => s, now: () => now, online: () => online, mayControl: () => true, report: (x) => reports[reports.length - 1] !== x && reports.push(x), control: (c) => commands.push(c), onBlocked: () => {}, canNudge: () => nudge, inBackground: () => true },
      () => now,
    );
  });
  const go = (secs: number) => {
    for (let i = 0; i < secs * 20; i++) {
      now += 50;
      v.advance(50);
      if (i % 5 === 0) sync.tick();
    }
    return positionAt(s, now) - v.currentTime;
  };

  it('joins a running movie and stays within a tenth of a second', () => {
    expect(Math.abs(go(20))).toBeLessThan(0.13);
    expect(v.paused).toBe(false);
  });

  it('corrects small drift by speed, not by jumping', () => {
    go(20);
    const seeks = v.seeks;
    (v as unknown as { pos: number }).pos -= 0.6;
    expect(Math.abs(go(15))).toBeLessThan(0.13);
    expect(v.seeks).toBe(seeks);
    go(10);
    expect(v.playbackRate).toBeCloseTo(1, 1);
  });

  it('learns how long jumps take on a slow device', () => {
    v.latency = 2500;
    expect(Math.abs(go(60))).toBeLessThan(0.3);
    expect(v.seeks).toBeLessThan(8);
  });

  it('on a TV player that cannot change speed, jumps instead and then leaves it alone', () => {
    nudge = false;
    v.latency = 800;
    expect(Math.abs(go(60))).toBeLessThan(0.8);
    const { seeks } = v;
    go(30);
    expect(v.seeks).toBe(seeks);
    expect(v.playbackRate).toBe(1);
  });

  it('reports buffering once it lasts, and "ready" when it recovers', () => {
    go(10);
    v.stalled = true;
    v.readyState = 2;
    go(0.6);
    expect(reports[reports.length - 1]).toBe('ready');
    go(2);
    expect(reports).toContain('buffering');
    v.stalled = false;
    v.readyState = 4;
    go(12);
    expect(reports[reports.length - 1]).toBe('ready');
  });

  it('waits paused at the exact spot, and starts at the agreed moment', () => {
    s = { ...s, phase: 'waiting', pos: 300, epoch: 2 };
    go(2);
    expect([v.paused, v.currentTime]).toEqual([true, 300]);
    expect(reports[reports.length - 1]).toBe('ready');
    s = { ...s, phase: 'playing', at: now + 600 };
    go(0.5);
    expect(v.paused).toBe(true);
    go(1);
    expect(v.paused).toBe(false);
  });

  it('keeps playing in step while the connection is down, and lets the person pause', () => {
    go(10);
    online = false;
    expect(Math.abs(go(30))).toBeLessThan(0.13);
    sync.pause();
    go(5);
    expect(v.paused).toBe(true);
    expect(commands).toEqual([]);
    online = true;
    expect(Math.abs(go(15))).toBeLessThan(0.13);
    expect(v.paused).toBe(false);
  });

  const el = () => v as unknown as HTMLVideoElement;
  const picture = () => positionAt(s, now) - movieTime(el());

  it('goes by the picture, not by the clock, when a converted stream starts early', () => {
    setShift(el(), -7.1);
    go(20);
    expect(Math.abs(picture())).toBeLessThan(0.1);
    // stopped: at exactly the same frame as the others, and what this person does is told in movie time
    s = { ...s, phase: 'paused', pos: 300, epoch: 2 };
    go(3);
    expect(movieTime(el())).toBeCloseTo(300, 2);
    s = { ...s, phase: 'playing', at: now, epoch: 3 };
    go(5);
    const was = positionAt(s, now);
    sync.pause();
    expect((commands[0] as { pos: number }).pos).toBeCloseTo(was, 0);
  });

  it('opens a new stream when this one can not get to the spot, instead of saying it is ready', () => {
    go(5);
    let opened = 0;
    (sync as unknown as { d: { reopen: () => void } }).d.reopen = () => void opened++;
    Object.defineProperty(v, 'currentTime', { get: () => 495, set: () => {} });
    s = { ...s, phase: 'waiting', pos: 416, epoch: 2 };
    reports = [];
    go(5);
    expect(opened).toBe(1);
  });

  it('aims again at once when a jump lands in a part that starts elsewhere', () => {
    go(10);
    s = { ...s, pos: 900, at: now, epoch: 2 };
    setShift(el(), -7.1);
    v.latency = 500;
    go(6);
    expect(Math.abs(picture())).toBeLessThan(0.3);
  });

  it('asks the group to line up again when it can not get back in step by itself', () => {
    go(10);
    v.latency = 1e9; // every jump takes forever
    (v as unknown as { pos: number }).pos -= 60;
    v.stalled = false;
    go(1);
    v.readyState = 4;
    v.seeking = false;
    v.latency = 0;
    Object.defineProperty(v, 'currentTime', { get: () => positionAt(s, now) - 20, set: () => {} });
    reports = [];
    go(9);
    expect(reports).toContain('buffering');
  });
});

describe('movie time', () => {
  it('learns from hls.js what each piece really shows', () => {
    const v = { currentTime: 100 } as HTMLVideoElement;
    const on: Record<string, (e: string, d: unknown) => void> = {};
    watchShift(v, { on: (e: string, f: () => void) => (on[e] = f) } as never);
    expect(movieTime(v)).toBe(100);
    on.hlsInitPtsFound('', { initPTS: -314187.9, timescale: 44100 });
    on.hlsLevelPtsUpdated('', { start: 99, end: 102 });
    on.hlsLevelPtsUpdated('', { start: 102, end: 105 });
    expect(movieTime(v)).toBeCloseTo(92.876, 2);
    expect(clockFor(v, 92.876)).toBeCloseTo(100, 2);
    // after a jump far away the difference is another one, and the first part keeps its own
    on.hlsInitPtsFound('', { initPTS: -90000, timescale: 90000 });
    on.hlsLevelPtsUpdated('', { start: 600, end: 603 });
    expect(movieTime(v)).toBeCloseTo(92.876, 2);
    expect(clockFor(v, 600)).toBe(601);
    // skipped back: loaded again over the middle of the first part, and now it shows something else there
    on.hlsLevelPtsUpdated('', { start: 100.5, end: 101.5 });
    expect([100, 101, 102].map((t) => Math.round(shiftAt(v, t)))).toEqual([-7, -1, -7]);
    // the next file plays as it is
    watchShift(v);
    expect(movieTime(v)).toBe(100);
  });
});

describe('reactions', () => {
  it('takes any one emoji, and nothing else', () => {
    for (const e of ['😂', '❤️', '👍🏽', '🇲🇽', '👨‍👩‍👧', '🏳️‍🌈', '🏴󠁧󠁢󠁥󠁮󠁧󠁿', '1️⃣', '✌️']) expect(isReaction(e), e).toBe(true);
    for (const e of ['', 'a', '1', '😂😂', 'lol 😂', '<b>', ' ', null, 5, '👨‍'.repeat(30)]) expect(isReaction(e), String(e)).toBe(false);
    expect(CHOICES.filter((e) => !isReaction(e))).toEqual([]);
    expect(new Set(CHOICES).size).toBe(CHOICES.length);
  });
  it('never puts the same one on two buttons', () => {
    expect(place(['a', 'b', 'c'], 0, 'x')).toEqual(['x', 'b', 'c']);
    expect(place(['a', 'b', 'c'], 0, 'c')).toEqual(['c', 'b', 'a']);
  });
});
