/**
 * Makes a video louder than 100%. For calls on the same computer: macOS turns every other app down a lot during a
 * FaceTime call and has no switch for it, but it can't tell how loud the sound was before.
 *
 * Quiet parts get the whole boost. Loud parts are held back so that they don't crackle.
 */
export const BOOSTS = [1, 2, 4, 8];

// Loud parts are squeezed above THRESHOLD, then turned up by POST, which puts the loudest moments just under the maximum.
const THRESHOLD = -14;
const RATIO = 20;
const POST = 11.5; // dB
/** Browsers add this by themselves after squeezing (Web Audio spec, "makeup gain"). */
const MAKEUP = -THRESHOLD * (1 - 1 / RATIO) * 0.6;
const gainOf = (db: number) => 10 ** (db / 20);

/** Straight up to 0.8, then bends towards 1, for the few milliseconds before the squeezing kicks in. */
function softCurve() {
  const n = 4097;
  return Float32Array.from({ length: n }, (_, i) => {
    const x = ((i / (n - 1)) * 2 - 1) * 4;
    const a = Math.abs(x);
    return Math.sign(x) * (a < 0.8 ? a : 0.8 + 0.19 * Math.tanh((a - 0.8) / 0.19));
  });
}

/** `input` to louder sound. Returns where the sound comes out, and the gain that sets the boost. */
export function boostChain(c: BaseAudioContext, input: AudioNode) {
  const drive = c.createGain();
  const squeeze = c.createDynamicsCompressor();
  squeeze.threshold.value = THRESHOLD;
  squeeze.knee.value = 0;
  squeeze.ratio.value = RATIO;
  squeeze.attack.value = 0.002;
  squeeze.release.value = 0.25;
  const post = c.createGain();
  post.gain.value = gainOf(POST - MAKEUP) / 4; // a curve only covers -1 to 1, so it is drawn at a quarter of the size
  const soft = c.createWaveShaper();
  soft.curve = softCurve();
  input.connect(drive).connect(squeeze).connect(post).connect(soft);
  const set = (boost: number) => drive.gain.setTargetAtTime(boost / gainOf(POST), c.currentTime, 0.03);
  drive.gain.value = 1 / gainOf(POST);
  return { out: soft, set };
}

/**
 * Safari and everything on an iPhone or iPad can't: Web Audio gets no sound from HLS there (WebKit bug 180696), and
 * taking the sound out of the video would break AirPlay.
 */
export const canBoost = () => typeof AudioContext !== 'undefined' && 'MediaSource' in window && !('webkitShowPlaybackTargetPicker' in HTMLVideoElement.prototype);

export interface Amp {
  /** `level` is the volume slider, 0 to 1. */
  set(boost: number, level: number): void;
  close(): void;
}
const amps = new WeakMap<HTMLVideoElement, Amp>();

/**
 * The video's amplifier, or with `make` a new one. Making one takes the sound out of the video for good, so only do it
 * once somebody wants the boost. The volume is then set here, after the boost, and the video's own volume stays at 1.
 */
export function ampOf(v: HTMLVideoElement, make = false): Amp | undefined {
  const had = amps.get(v);
  if (had || !make) return had;
  const c = new AudioContext({ latencyHint: 'balanced' });
  const chain = boostChain(c, c.createMediaElementSource(v));
  const slider = c.createGain();
  slider.gain.value = v.muted ? 0 : v.volume;
  chain.out.connect(slider).connect(c.destination);
  // a stopped context means silence: wake it up whenever the video plays
  const wake = () => void (c.state !== 'closed' && c.state !== 'running' && c.resume().catch(() => {}));
  const onState = () => void (v.paused || wake());
  v.addEventListener('play', wake);
  c.addEventListener('statechange', onState);
  wake();
  const amp: Amp = {
    set(boost, level) {
      v.volume = 1;
      chain.set(boost);
      slider.gain.setTargetAtTime(level, c.currentTime, 0.01);
      onState();
    },
    close() {
      amps.delete(v);
      v.removeEventListener('play', wake);
      c.removeEventListener('statechange', onState);
      c.close().catch(() => {});
    },
  };
  amps.set(v, amp);
  return amp;
}
