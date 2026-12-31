import { positionAt, type Command, type PartyState, type Status } from '../../party/protocol';
import { clockFor, movieTime, shiftAt, wentAstray } from './movieClock';

type Video = HTMLVideoElement & { webkitDisplayingFullscreen?: boolean; webkitCurrentPlaybackTargetIsWireless?: boolean; webkitPresentationMode?: string };

export interface SyncDeps {
  video(): Video | null;
  /** The party's state while this video is what the party watches, else null. */
  state(): PartyState | null;
  /** Server time in ms. */
  now(): number;
  /** False while the connection is down; the last known state then keeps counting. */
  online(): boolean;
  mayControl(): boolean;
  report(s: Status, epoch: number, pos: number): void;
  control(c: Command): void;
  /** The browser refuses to play until the person taps something. */
  onBlocked(b: boolean): void;
  /** Changing the speed slightly to catch up doesn't work on TV sets' own players and over AirPlay. */
  canNudge(): boolean;
  /** Load the video again, at where the party is. */
  reopen?(): void;
  /** Browser tabs may keep playing out of sight. A TV app must not. */
  inBackground(): boolean;
}

/** In step: people in different rooms can't tell. Speed correction starts above the first and stops below the second. */
const DRIFT_START = 0.08;
const DRIFT_STOP = 0.025;
/** Out of video for this long counts as buffering. Shorter hiccups are caught up without bothering anyone. */
const STALL = 1100;
/** Further off than IN_STEP for this long, although it tries: the group stops for a moment so everyone lines up again. */
const IN_STEP = 1;
const REGROUP = 7000;
/** Nothing at the new spot for this long, although other pieces came in: open a new stream. */
const ASTRAY = 4000;

const isBuffered = (v: HTMLVideoElement, t: number) => {
  for (let i = 0; i < v.buffered.length; i++) if (t >= v.buffered.start(i) && t + 1 < v.buffered.end(i)) return true;
  return false;
};
/** Where the next loaded part begins. */
const after = (v: HTMLVideoElement, t: number) => {
  for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) > t) return v.buffered.start(i);
};
const ahead = (v: HTMLVideoElement) => {
  for (let i = 0; i < v.buffered.length; i++) if (v.currentTime >= v.buffered.start(i) - 0.1 && v.currentTime <= v.buffered.end(i)) return v.buffered.end(i) - v.currentTime;
  return 0;
};

/**
 * Keeps one <video> where the party is. Call tick() about four times a second, and pass on the video's play,
 * pause and seeking events, so that using the phone's own full-screen buttons counts as using ours.
 */
export class PartySync {
  /** Paused by the person while offline: leave it alone until the party is back. */
  private solo = false;
  private wantPaused = true;
  private epoch = NaN;
  private epochSince = 0;
  private fixes = 0;
  private fixAt = -Infinity;
  private stalledSince = 0;
  private catching = true;
  private nudging = false;
  private seekSent = 0;
  /** Seconds a jump takes, learned as it goes: to video already loaded, and to video that has to be fetched. */
  private lag = { near: 0.05, far: 0.4 };
  private jumpKind: 'near' | 'far' = 'far';
  private backoff = 0;
  private calmSince = 0;
  private playTried = -Infinity;
  private blocked = false;
  private ownSeek = -Infinity;
  private startTimer: ReturnType<typeof setTimeout> | undefined;
  private rebuffer = false;
  /** How many times it ran dry lately: a connection that keeps failing needs more in store. */
  private dry = 0;
  private dryAt = -Infinity;
  /** Since when it has been playing out of step. */
  private offSince = 0;
  /** What the last jump assumed about the stream (see movieClock.ts), and how often that was wrong in a row. */
  private jumpShift = 0;
  private aims = 0;
  private reopened = -Infinity;
  /** The device itself stopped the video, because the phone was locked or the app was left. */
  private suspended = false;

  constructor(private d: SyncDeps, private t: () => number = () => performance.now()) {}

  stop() {
    clearTimeout(this.startTimer);
    const v = this.d.video();
    if (v) v.playbackRate = this.d.state()?.rate ?? 1;
  }

  /** Where the group is, for loading a stream at the right place. */
  target() {
    const s = this.d.state();
    return s ? positionAt(s, this.d.now()) : undefined;
  }

  /** A new stream is loading (other quality or audio track, next episode). */
  loading() {
    this.catching = true;
    this.stalledSince = 0;
  }

  // ---------- what the person does ----------
  play() {
    const v = this.d.video();
    const s = this.d.state();
    if (!v || !s) return;
    this.setBlocked(false);
    this.solo = false;
    if (!this.d.online()) return this.tick();
    if (s.phase === 'paused') this.d.control({ t: 'play' });
    else this.playTried = -Infinity;
    // inside the tap, or phones won't allow it later when everyone is ready
    if (v.paused) this.unlock(v);
    this.tick();
  }
  pause() {
    const v = this.d.video();
    if (!v) return;
    this.halt(v);
    if (this.d.online()) this.d.control({ t: 'pause', pos: Math.max(0, movieTime(v)) });
    else this.solo = true;
  }
  seek(to: number) {
    const v = this.d.video();
    if (!v) return;
    this.jump(v, to);
    if (this.d.online()) this.d.control({ t: 'seek', pos: Math.max(0, to) });
    else this.solo = true;
  }
  /** A first play() during a tap gives the page permission for the later ones that the party starts. */
  private unlock(v: Video) {
    this.wantPaused = false;
    v.play().then(
      () => this.tick(),
      (e: DOMException) => e.name === 'NotAllowedError' && this.setBlocked(true),
    );
  }

  // ---------- video events ----------
  /** The phone's own full-screen player, picture-in-picture or the TV's remote: these bypass our buttons. */
  private native(v: Video) {
    return !!v.webkitDisplayingFullscreen || !!v.webkitCurrentPlaybackTargetIsWireless || v.webkitPresentationMode === 'picture-in-picture' || document.pictureInPictureElement === v;
  }
  onPause() {
    const v = this.d.video();
    const s = this.d.state();
    if (!v || !s || this.wantPaused || v.ended || v.seeking || v.readyState < 2) return;
    if (s.phase === 'playing' && this.native(v)) {
      if (this.d.mayControl()) this.pause();
    } else if (document.hidden) {
      this.suspended = true;
      this.report('away', s, v);
    }
  }
  onPlay() {
    const v = this.d.video();
    const s = this.d.state();
    if (!v || !s || !this.wantPaused) return;
    if (s.phase === 'paused' && this.native(v) && this.d.mayControl()) this.play();
    else if (!this.solo) this.halt(v);
  }
  onSeeking() {
    const v = this.d.video();
    const s = this.d.state();
    if (!v || !s || this.t() - this.ownSeek < 1500 || !this.native(v) || v.readyState < 1) return;
    const at = movieTime(v);
    if (Math.abs(at - positionAt(s, this.d.now())) > 2 && this.d.mayControl()) this.seek(at);
  }

  // ---------- keeping in step ----------
  private halt(v: Video) {
    this.wantPaused = true;
    if (!v.paused) v.pause();
  }
  /** The clock position for a moment of the movie, or the nearest there is. */
  private place(v: Video, movie: number) {
    const end = isFinite(v.duration) && v.duration > 0 ? v.duration - 0.05 : Infinity;
    return Math.max(0, Math.min(end, clockFor(v, movie)));
  }
  private jump(v: Video, to: number) {
    this.ownSeek = this.t();
    const clock = this.place(v, to);
    this.jumpShift = to - clock;
    v.currentTime = clock;
  }
  private rate(v: Video, r: number) {
    if (Math.abs(v.playbackRate - r) > 0.004) v.playbackRate = r;
  }
  private setBlocked(b: boolean) {
    if (this.blocked === b) return;
    this.blocked = b;
    this.d.onBlocked(b);
  }
  private report(status: Status, s: PartyState, v: Video) {
    this.d.report(status, s.epoch, Math.max(0, movieTime(v)));
  }

  tick() {
    const v = this.d.video();
    const s = this.d.state();
    if (!v || !s) return;
    if (this.d.online() && this.solo) this.solo = false;
    if (this.solo) return;
    const t = this.t();
    if (s.epoch !== this.epoch) {
      this.epoch = s.epoch;
      this.epochSince = t;
      this.fixes = 0;
      this.stalledSince = 0;
      this.offSince = 0;
      this.aims = 0;
    }
    if (v.readyState < 1) return this.report('loading', s, v);
    if (v.seeking && t - this.ownSeek > ASTRAY && !isBuffered(v, v.currentTime) && wentAstray(v, this.ownSeek) && this.reopen(t)) return this.report('loading', s, v);
    const now = this.d.now();
    clearTimeout(this.startTimer);
    if (s.phase === 'playing' && now >= s.at) this.follow(v, s, now, t);
    else {
      this.stand(v, s, t);
      if (s.phase === 'playing') this.startTimer = setTimeout(() => this.tick(), s.at - now);
    }
  }

  /** Not again and again: opening a stream takes a while too. */
  private reopen(t: number) {
    if (!this.d.reopen || t - this.reopened < 15_000) return false;
    this.reopened = t;
    this.d.reopen();
    return true;
  }

  /** Paused, or waiting for the others: be stopped at exactly the right spot. */
  private stand(v: Video, s: PartyState, t: number) {
    this.halt(v);
    this.nudging = false;
    this.rate(v, s.rate);
    const end = isFinite(v.duration) && v.duration > 0 ? v.duration - 0.05 : Infinity;
    const want = this.place(v, s.pos);
    const off = Math.abs(v.currentTime - want);
    // two pieces don't quite meet, and the spot is in between: a browser that is paused waits there forever
    if (v.seeking && t - this.ownSeek > 1200) {
      const next = after(v, want);
      if (next !== undefined && next - want < 2) {
        this.fixes = 3;
        this.ownSeek = t;
        v.currentTime = next + 0.02;
        return this.report('loading', s, v);
      }
    }
    // a few tries only: over AirPlay the position is never exact
    if (off > (this.d.canNudge() ? 0.05 : 0.2) && (!v.seeking || isBuffered(v, want)) && this.fixes < 3 && t - this.fixAt > 700) {
      this.fixes++;
      this.fixAt = t;
      this.jump(v, s.pos);
      return this.report('loading', s, v);
    }
    if (v.seeking) return this.report('loading', s, v);
    // it can't get to that spot in this stream
    if (off > 3 && this.d.canNudge() && this.reopen(t)) return this.report('loading', s, v);
    const waited = t - this.epochSince;
    // iPhones load nothing more while paused, so don't insist
    const enough = v.readyState >= 3 || waited > 4000;
    // after running dry, collect a few seconds first or it happens again right away
    const store = Math.min(20, 4 * 2 ** (this.dry - 1));
    const cushion = !this.rebuffer || ahead(v) > store || waited > Math.min(15_000, store * 1500) || v.currentTime + ahead(v) > end - 1;
    if (enough && cushion) {
      this.catching = false;
      if (s.phase === 'playing') this.rebuffer = false;
      this.report(this.blocked ? 'blocked' : 'ready', s, v);
    } else this.report('loading', s, v);
  }

  private follow(v: Video, s: PartyState, now: number, t: number) {
    const end = isFinite(v.duration) && v.duration > 0 ? v.duration : Infinity;
    const target = positionAt(s, now);
    if (v.ended || clockFor(v, target) >= end) return; // the end of the video is the player's business
    this.wantPaused = false;
    if (!document.hidden) this.suspended = false;
    if (document.hidden && v.paused && (this.suspended || !this.d.inBackground())) return this.report('away', s, v);
    if (v.paused) {
      if (t - this.playTried < 1000) return;
      this.playTried = t;
      v.play().then(
        () => this.setBlocked(false),
        (e: DOMException) => {
          if (e.name !== 'NotAllowedError') return;
          this.setBlocked(true);
          this.report('blocked', s, v);
        },
      );
    }
    if (this.blocked) return this.report('blocked', s, v);

    if (v.readyState < 3 || v.seeking) {
      // the server put this moment somewhere else than asked, so waiting here would take forever
      const there = this.place(v, target);
      if (Math.abs(there - v.currentTime) > 0.3 && isBuffered(v, there) && this.aims < 4 && t - this.fixAt > 700) {
        this.aims++;
        this.fixAt = t;
        this.jump(v, target);
      }
      this.stalledSince ||= t;
      if (this.catching) return this.report('loading', s, v);
      if (t - this.stalledSince > STALL) {
        this.rebuffer = true;
        this.dry = t - this.dryAt < 5 * 60_000 ? this.dry + 1 : 1;
        this.dryAt = t;
        this.catching = true; // say it once; from here on it is catching up
        this.report('buffering', s, v);
      }
      return;
    }
    if (this.seekSent) {
      // how long a jump takes on this device and connection, to aim ahead next time
      const took = Math.min(6, (t - this.seekSent) / 1000);
      this.lag[this.jumpKind] = this.lag[this.jumpKind] * 0.4 + took * 0.6;
      this.seekSent = 0;
    }
    this.stalledSince = 0;

    const drift = target - movieTime(v); // above 0: behind
    const size = Math.abs(drift);
    if (size < 1.5) {
      this.catching = false;
      this.rebuffer = false;
      this.report('ready', s, v);
      this.calmSince ||= t;
      if (t - this.calmSince > 10_000) this.backoff = 0;
    } else {
      this.calmSince = 0;
      this.report('loading', s, v);
    }
    if (size < IN_STEP) this.offSince = this.aims = 0;
    else {
      this.offSince ||= t;
      // chasing a movie that keeps running can take a slow connection forever, and meanwhile people see different things
      if (t - this.offSince > REGROUP) {
        this.offSince = 0;
        return this.report('buffering', s, v);
      }
    }

    const nudge = this.d.canNudge();
    const kind = isBuffered(v, clockFor(v, target)) ? 'near' : 'far';
    if (size > (!nudge ? 0.8 : kind === 'near' && this.lag.near < 0.5 ? 0.8 : 2)) {
      this.nudging = false;
      this.rate(v, s.rate);
      // back off when jumping doesn't help, or a slow connection would never get to play at all
      // but a stream that turned out to start somewhere else than it said only needs aiming again
      const missed = Math.abs(shiftAt(v) - this.jumpShift) > 0.3 && this.aims < 2;
      if (missed) this.aims++;
      else {
        if (t - this.fixAt < Math.min(30_000, 2500 * 2 ** this.backoff)) {
          // it did land, but nowhere near
          if (nudge && size > 8 && t - this.fixAt > 1500) this.reopen(t);
          return;
        }
        this.backoff++;
      }
      this.fixAt = t;
      this.catching = true;
      this.seekSent = t;
      this.jumpKind = kind;
      return this.jump(v, target + this.lag[kind] * s.rate);
    }
    if (!nudge) return this.rate(v, s.rate);
    if (size > DRIFT_START) this.nudging = true;
    else if (size < DRIFT_STOP) this.nudging = false;
    // up to 6% faster or slower is not noticeable; use more only when far off
    const max = size > 0.8 ? 0.15 : size > 0.3 ? 0.1 : 0.06;
    this.rate(v, this.nudging ? s.rate * (1 + Math.max(-max, Math.min(max, drift * 0.4))) : s.rate);
  }
}
