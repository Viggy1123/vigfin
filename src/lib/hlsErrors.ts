import type Hls from 'hls.js';

const NETWORK_TRIES = 6;
const MEDIA_TRIES = 2;

/**
 * Whether to hand HLS to the browser itself. Only Apple's player: AirPlay needs it. Chrome says it can play HLS too
 * since version 142, but its player freezes on gaps and gives up on glitches that hls.js gets past.
 */
export const playsHlsItself = (v: HTMLVideoElement) =>
  !!v.canPlayType('application/vnd.apple.mpegurl') && ('webkitShowPlaybackTargetPicker' in v || !('MediaSource' in window));

/**
 * Keeps an hls.js stream going through hiccups, and calls `fail` once it is really broken.
 * `played` tells whether any video had arrived by then.
 */
export function recoverHls(h: Hls, Ctor: typeof Hls, url: string, fail: (played: boolean) => void) {
  let network = 0;
  let media = 0;
  let mediaAt = 0;
  let played = false;
  let timer = 0;
  let glitchAt = NaN;
  /** The person wants it playing. The browser also pauses by itself when it hits video it can't decode. */
  let wanted = false;
  let video: HTMLMediaElement | null = null;

  /** Set when hls.js asked for a restart just now: where it carries on, or NaN if it was given up. */
  let asked: number | undefined;

  /** Where the last restart carried on. 0 before that. */
  let sentTo = 0;

  const restart = h.recoverMediaError.bind(h);
  const glitch = () => {
    // a video that was just started over says 0 until it has jumped to its spot
    const at = video?.currentTime || sentTo;
    const resume = wanted;
    // a rare glitch in a long movie is fine; several in a row means this browser can't decode the stream
    const now = performance.now();
    if (now - mediaAt > 60_000 || at > glitchAt + 5) media = 0;
    mediaAt = now;
    if (media++ >= MEDIA_TRIES) return void fail(played);
    const stuck = Math.abs(at - glitchAt) < 2;
    glitchAt = at;
    console.warn(`Vigfin: video glitch at ${at.toFixed(1)} s, ${stuck ? 'skipping past it' : 'loading it again'}`, video?.error?.message ?? '');
    restart();
    let from = at || -1; // -1: where the stream was going to start
    const pieces = h.levels?.[Math.max(0, h.loadLevel)]?.details?.fragments ?? [];
    const next = pieces.find((f) => f.start > at);
    // Broken in the file itself: carry on from the next piece, a few seconds on (decoding can only start at the start of
    // one). The same in a hole between two pieces, where hls.js finds nothing to load and waits forever.
    if (stuck) from = next ? next.start + 0.1 : at + 2;
    else if (next && at > 0 && !pieces.some((f) => f.start <= at && f.end > at)) from = next.start + 0.1;
    // hls.js doesn't load anything by itself when the clock says 0
    h.startLoad(from);
    sentTo = Math.max(0, from);
    // starting over leaves the video paused
    if (resume) video?.play().catch(() => {});
    return from;
  };
  // Sometimes hls.js notices the glitch before the video says so. Its own restart leaves the video paused and wipes the
  // error before onError below sees it, so take its place.
  h.recoverMediaError = () => void (asked = glitch() ?? NaN);
  const onPlaying = () => void (wanted = true);
  const onPause = () => void (video?.error || (wanted = false));
  // hls.js doesn't notice when the browser fails to decode something it had already accepted
  const onError = () => video?.error?.code === 3 && glitch(); // MEDIA_ERR_DECODE
  const unbind = () => {
    video?.removeEventListener('playing', onPlaying);
    video?.removeEventListener('pause', onPause);
    video?.removeEventListener('error', onError);
  };
  h.on(Ctor.Events.MEDIA_ATTACHING, (_e, d) => {
    unbind();
    video = d.media;
    video.addEventListener('playing', onPlaying);
    video.addEventListener('pause', onPause);
    video.addEventListener('error', onError);
  });
  h.on(Ctor.Events.FRAG_BUFFERED, () => {
    played = true;
    network = 0;
  });
  h.on(Ctor.Events.DESTROYING, () => {
    window.clearTimeout(timer);
    unbind();
  });
  h.on(Ctor.Events.ERROR, (_e, d) => {
    const from = asked;
    asked = undefined;
    if (!d.fatal) return;
    if (from !== undefined) {
      // restarted already, but hls.js stops loading after a fatal error
      if (!Number.isNaN(from)) h.startLoad(from);
      return;
    }
    // a stream that is just starting on the server can take a few seconds to answer
    if (d.type === Ctor.ErrorTypes.NETWORK_ERROR && network++ < NETWORK_TRIES) {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (/^manifest/.test(d.details)) h.loadSource(url); // startLoad() alone never asks for the playlist again
        else h.startLoad();
      }, 1500);
      return;
    }
    if (d.type === Ctor.ErrorTypes.MEDIA_ERROR) return glitch();
    fail(played);
  });
}
