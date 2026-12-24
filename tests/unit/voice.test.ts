import { describe, expect, it } from 'vitest';
import { decode, Encoder, FRAME, loudness, RATE, Reserve, Shrink } from '../../src/lib/voiceCodec';

const tone = (n: number, hz: number, rate: number, from = 0) => Float32Array.from({ length: n }, (_, i) => 0.4 * Math.sin((2 * Math.PI * hz * (from + i)) / rate));

describe('voice frames', () => {
  it('survive coding, also when one goes missing', () => {
    const e = new Encoder();
    const frames = [0, 1, 2, 3].map((i) => tone(FRAME, 300, RATE, i * FRAME));
    const coded = frames.map((f) => e.encode(f));
    expect(coded[0].byteLength).toBe(3 + FRAME / 2);
    for (const i of [1, 3]) {
      const back = decode(coded[i]);
      const noise = loudness(back.map((x, j) => x - frames[i][j]));
      expect(noise).toBeLessThan(loudness(frames[i]) / 20);
    }
    expect(decode(new ArrayBuffer(2))).toHaveLength(0);
  });

  it('come out of any sound card at our rate without clicks between blocks', () => {
    for (const rate of [44_100, 48_000, 96_000]) {
      const out: number[] = [];
      const s = new Shrink(rate, (f) => out.push(...f));
      for (let at = 0; at < rate; at += 128) s.push(tone(128, 440, rate, at));
      expect(out.length).toBeGreaterThan(RATE - 2 * FRAME);
      const want = tone(out.length, 440, RATE);
      expect(Math.max(...out.map((x, i) => Math.abs(x - want[i])))).toBeLessThan(0.02);
    }
  });
});

describe('reserve against uneven arrival', () => {
  const block = new Float32Array(480); // 10 ms at 48 kHz
  const play = (r: Reserve, ms: number) => {
    let heard = 0;
    for (let i = 0; i < ms; i += 10) {
      r.pull(block, 48_000);
      if (loudness(block) > 0.01) heard += 10;
    }
    return heard;
  };
  const f = () => tone(FRAME, 300, RATE);

  it('waits for a few frames, then plays all of them', () => {
    const r = new Reserve();
    r.push(f());
    expect(play(r, 20)).toBe(0);
    r.push(f());
    r.push(f());
    expect(play(r, 400)).toBeGreaterThanOrEqual(110);
  });
  it('plays a word that is shorter than the reserve', () => {
    const r = new Reserve();
    r.push(f());
    expect(play(r, 400)).toBeGreaterThanOrEqual(30);
  });
  it('keeps more in reserve after running dry, and never falls far behind', () => {
    const r = new Reserve();
    const before = r.target;
    for (let i = 0; i < 3; i++) r.push(f());
    play(r, 200);
    r.push(f());
    expect(r.target).toBeGreaterThan(before);
    for (let i = 0; i < 100; i++) r.push(f());
    expect(play(r, 5000)).toBeLessThan(900);
  });
});
