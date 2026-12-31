import type Hls from 'hls.js';

/**
 * A converted stream doesn't always show what its clock says. Jellyfin starts converting at the keyframe before the
 * requested spot, up to 10 seconds early, and the browser plays that as if it were the spot itself. The clock then
 * says 1:40 while the picture is from 1:33, and somebody else's stream of the same movie is right, or off by another
 * amount. The pieces themselves carry their real time, so the difference is known: hls.js calls it initPTS.
 *
 * "Movie time" here is the time of the picture. "Clock" is video.currentTime.
 */
interface Piece {
  frag: { start: number; duration: number };
  shift: number;
}
interface Shifts {
  /** Of the piece that came in last. */
  last: number;
  pieces: Map<number | string, Piece>;
}
const known = new WeakMap<HTMLVideoElement, Shifts>();

/** A recording can start counting anywhere, for example at the time of day. That says nothing about the picture. */
const MOST = 30;

const pieceAt = (s: Shifts, ok: (p: Piece) => boolean) => {
  for (const p of s.pieces.values()) if (ok(p)) return p;
};

/** Movie time minus clock, at `clock`. 0 for a file played as it is. */
export function shiftAt(v: HTMLVideoElement, clock = v.currentTime) {
  const s = known.get(v);
  if (!s) return 0;
  return pieceAt(s, ({ frag }) => clock >= frag.start && clock < frag.start + frag.duration)?.shift ?? s.last;
}
export const movieTime = (v: HTMLVideoElement) => v.currentTime + shiftAt(v);
/** Where to put the clock to see this moment of the movie. A guess for parts that haven't been loaded yet. */
export function clockFor(v: HTMLVideoElement, movie: number) {
  const s = known.get(v);
  if (!s) return movie;
  // the stretch being watched first: after a jump the same moment can be in two places
  const here = movie - shiftAt(v);
  if (Math.abs(shiftAt(v, here) - shiftAt(v)) < 0.01) return here;
  const p = pieceAt(s, ({ frag, shift }) => movie - shift >= frag.start && movie - shift < frag.start + frag.duration);
  return movie - (p?.shift ?? s.last);
}

/** Call for every new stream. Without `h`, the browser plays it by itself and its clock is taken as it is. */
export function watchShift(v: HTMLVideoElement, h?: Hls, onChange: () => void = () => {}) {
  if (!h) return void known.delete(v);
  const s: Shifts = { last: 0, pieces: new Map() };
  known.set(v, s);
  // by name: importing the list of events would load all of hls.js
  h.on('hlsInitPtsFound' as Parameters<Hls['on']>[0], ((_: unknown, d: { initPTS: number; timescale: number }) => {
    const shift = d.initPTS / d.timescale;
    s.last = Math.abs(shift) < MOST ? shift : 0;
  }) as never);
  h.on('hlsFragParsed' as Parameters<Hls['on']>[0], ((_: unknown, d: { frag: Piece['frag'] & { sn: number | string } }) => {
    s.pieces.set(d.frag.sn, { frag: d.frag, shift: s.last });
    onChange();
  }) as never);
}
/** For tests. */
export const setShift = (v: HTMLVideoElement, last: number) => void known.set(v, { last, pieces: new Map() });
