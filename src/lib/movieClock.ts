import type Hls from 'hls.js';

/**
 * A converted stream doesn't always show what its clock says. Jellyfin starts converting at the keyframe before the
 * requested spot, up to 10 seconds early, and the browser plays that as if it were the spot itself. The clock then
 * says 1:40 while the picture is from 1:33, and somebody else's stream of the same movie is right, or off by another
 * amount. The pieces themselves carry their real time, so the difference is known: hls.js calls it initPTS.
 *
 * "Movie time" here is the time of the picture. "Clock" is video.currentTime.
 */
interface Stretch {
  /** On the clock. */
  start: number;
  end: number;
  shift: number;
}
interface Shifts {
  /** Of the piece that came in last. */
  last: number;
  /** What was loaded where. Never overlapping: loading a spot again, possibly with another shift, replaces what was there. */
  loaded: Stretch[];
  /** The piece that came in last, and when. */
  piece?: { start: number; end: number; at: number };
}
const known = new WeakMap<HTMLVideoElement, Shifts>();

/** A recording can start counting anywhere, for example at the time of day. That says nothing about the picture. */
const MOST = 300;

const at = (s: Shifts, clock: number) => s.loaded.find((x) => clock >= x.start && clock < x.end);

/** Movie time minus clock, at `clock`. 0 for a file played as it is. */
export function shiftAt(v: HTMLVideoElement, clock = v.currentTime) {
  const s = known.get(v);
  return s ? (at(s, clock)?.shift ?? s.last) : 0;
}
export const movieTime = (v: HTMLVideoElement) => v.currentTime + shiftAt(v);
/** Where to put the clock to see this moment of the movie. A guess for parts that haven't been loaded yet. */
export function clockFor(v: HTMLVideoElement, movie: number) {
  const s = known.get(v);
  if (!s) return movie;
  // the stretch being watched first: after a jump the same moment can be in two places
  const here = movie - shiftAt(v);
  if (Math.abs(shiftAt(v, here) - shiftAt(v)) < 0.01) return here;
  const x = s.loaded.find((x) => movie - x.shift >= x.start && movie - x.shift < x.end);
  return movie - (x?.shift ?? s.last);
}

/**
 * After a jump at `since`: something came in, but for another spot. With some MP4 files Jellyfin only guesses which
 * piece holds which moment, and once it is wrong the right one never comes. A new stream starts at the right spot.
 */
export function wentAstray(v: HTMLVideoElement, since: number) {
  const p = known.get(v)?.piece;
  return !!p && p.at > since && (v.currentTime < p.start - 1 || v.currentTime > p.end + 1);
}

/** Call for every new stream. Without `h`, the browser plays it by itself and its clock is taken as it is. */
export function watchShift(v: HTMLVideoElement, h?: Hls) {
  if (!h) return void known.delete(v);
  const s: Shifts = { last: 0, loaded: [] };
  known.set(v, s);
  // by name: importing the list of events would load all of hls.js
  type Event = Parameters<Hls['on']>[0];
  h.on('hlsInitPtsFound' as Event, ((_: unknown, d: { initPTS: number; timescale: number }) => {
    const shift = d.initPTS / d.timescale;
    s.last = Math.abs(shift) < MOST ? shift : 0;
  }) as never);
  // where a piece really went. The start in the playlist is no use: it moves when the pieces around it load.
  h.on('hlsLevelPtsUpdated' as Event, ((_: unknown, { start, end }: { start: number; end: number }) => {
    if (!(end > start)) return;
    s.piece = { start, end, at: performance.now() };
    const rest = s.loaded.flatMap((x) => [
      { ...x, end: Math.min(x.end, start) },
      { ...x, start: Math.max(x.start, end) },
    ]);
    s.loaded = [...rest.filter((x) => x.end > x.start), { start, end, shift: s.last }];
    // pieces that follow each other are one stretch
    const [a, b] = [s.loaded.find((x) => x.end === start && x.shift === s.last), s.loaded[s.loaded.length - 1]];
    if (a) {
      b.start = a.start;
      s.loaded.splice(s.loaded.indexOf(a), 1);
    }
  }) as never);
}
/** For tests. */
export const setShift = (v: HTMLVideoElement, last: number) => void known.set(v, { last, loaded: [] });
