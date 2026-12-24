// Sound for the voice chat when two people can't connect directly and it goes through the server instead.
// 16 kHz mono in frames of 40 ms, 4 bits per sample (IMA ADPCM): about 65 kbit/s, and every browser can do it.

export const RATE = 16_000;
export const FRAME = 640;

const STEPS = [
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272,
  2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
];
const TURN = [-1, -1, -1, -1, 2, 4, 6, 8];
const clamp = (n: number, lo: number, hi: number) => (n < lo ? lo : n > hi ? hi : n);

/** One coded sample: the next prediction and step. Both sides run this, so they stay the same. */
function advance(code: number, guess: number, step: number): [number, number] {
  const size = STEPS[step];
  let d = size >> 3;
  if (code & 4) d += size;
  if (code & 2) d += size >> 1;
  if (code & 1) d += size >> 2;
  return [clamp(code & 8 ? guess - d : guess + d, -32768, 32767), clamp(step + TURN[code & 7], 0, 88)];
}

export class Encoder {
  private guess = 0;
  private step = 0;

  /** Samples between -1 and 1 to bytes. Every frame carries the state it starts from, so a missing one does no harm. */
  encode(pcm: Float32Array): ArrayBuffer {
    const out = new DataView(new ArrayBuffer(3 + Math.ceil(pcm.length / 2)));
    out.setInt16(0, this.guess);
    out.setUint8(2, this.step);
    for (let i = 0; i < pcm.length; i++) {
      let rest = Math.round(clamp(pcm[i], -1, 1) * 32767) - this.guess;
      let code = 0;
      if (rest < 0) {
        code = 8;
        rest = -rest;
      }
      let size = STEPS[this.step];
      for (const bit of [4, 2, 1]) {
        if (rest >= size) {
          code |= bit;
          rest -= size;
        }
        size >>= 1;
      }
      [this.guess, this.step] = advance(code, this.guess, this.step);
      const at = 3 + (i >> 1);
      out.setUint8(at, i & 1 ? out.getUint8(at) | (code << 4) : code);
    }
    return out.buffer as ArrayBuffer;
  }
}

export function decode(frame: ArrayBuffer): Float32Array {
  if (frame.byteLength < 4) return new Float32Array(0);
  const d = new DataView(frame);
  let guess = d.getInt16(0);
  let step = clamp(d.getUint8(2), 0, 88);
  const out = new Float32Array((frame.byteLength - 3) * 2);
  for (let i = 0; i < out.length; i++) {
    const b = d.getUint8(3 + (i >> 1));
    [guess, step] = advance(i & 1 ? b >> 4 : b & 15, guess, step);
    out[i] = guess / 32768;
  }
  return out;
}

export const loudness = (pcm: Float32Array) => {
  let sum = 0;
  for (const x of pcm) sum += x * x;
  return Math.sqrt(sum / (pcm.length || 1));
};

/** From the sound card's rate to ours, in whole frames. The input must hold nothing above 8 kHz any more. */
export class Shrink {
  private frame = new Float32Array(FRAME);
  private filled = 0;
  private at = 0; // where the next sample is, counted from the start of the coming block
  private last = 0;
  constructor(private from: number, private full: (frame: Float32Array) => void) {}

  push(block: Float32Array) {
    const step = this.from / RATE;
    for (; this.at <= block.length - 1; this.at += step) {
      const i = Math.floor(this.at);
      const a = i < 0 ? this.last : block[i];
      this.frame[this.filled++] = a + (block[i + 1 < block.length ? i + 1 : i] - a) * (this.at - i);
      if (this.filled === FRAME) {
        this.full(this.frame);
        this.frame = new Float32Array(FRAME);
        this.filled = 0;
      }
    }
    this.at -= block.length;
    this.last = block[block.length - 1];
  }
}

/**
 * Frames arrive in fits and starts, so some are kept in reserve before playing. The reserve grows when it runs out
 * in the middle of a sentence, shrinks slowly while all is well, and is cut short when it gets too long.
 */
export class Reserve {
  private frames: Float32Array[] = [];
  private at = 0;
  private held = 0;
  private playing = false;
  private silent = 0;
  private ranOut = false;
  /** Samples to collect before starting. */
  target = RATE * 0.1;

  push(f: Float32Array) {
    // sound again within 0.4 s of running out: that was a gap in the connection, not the end of a sentence
    if (this.ranOut && this.silent < RATE * 0.4) this.target = Math.min(RATE * 0.4, this.target * 1.4);
    this.ranOut = false;
    if (!this.playing && !this.held) this.silent = 0;
    this.frames.push(f);
    this.held += f.length;
    while (this.held > this.target + RATE * 0.3 && this.frames.length > 1) {
      this.held -= this.frames.shift()!.length - this.at;
      this.at = 0;
    }
  }

  /** Fill a block for a sound card that runs at `rate`. */
  pull(out: Float32Array, rate: number) {
    const step = RATE / rate;
    if (!this.playing) {
      this.silent += out.length * step;
      // a short word is all there is: don't wait for more forever
      if (!this.held || (this.held < this.target && this.silent < this.target * 1.5)) return void out.fill(0);
      this.playing = true;
    }
    for (let i = 0; i < out.length; i++) {
      const f = this.frames[0];
      if (!f) {
        out.fill(0, i);
        this.playing = false;
        this.ranOut = true;
        this.silent = 0;
        this.at = 0;
        this.held = 0;
        return;
      }
      const n = Math.floor(this.at);
      const next = n + 1 < f.length ? f[n + 1] : (this.frames[1]?.[0] ?? 0);
      out[i] = f[n] + (next - f[n]) * (this.at - n);
      this.at += step;
      this.held -= step;
      if (this.at >= f.length) {
        this.at -= f.length;
        this.frames.shift();
      }
    }
    this.target = Math.max(RATE * 0.08, this.target - out.length * step * 0.0005);
  }
}
