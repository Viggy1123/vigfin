import type Hls from 'hls.js';

const NETWORK_TRIES = 6;
const MEDIA_TRIES = 2;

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
  h.on(Ctor.Events.FRAG_BUFFERED, () => {
    played = true;
    network = 0;
  });
  h.on(Ctor.Events.DESTROYING, () => window.clearTimeout(timer));
  h.on(Ctor.Events.ERROR, (_e, d) => {
    if (!d.fatal) return;
    // a stream that is just starting on the server can take a few seconds to answer
    if (d.type === Ctor.ErrorTypes.NETWORK_ERROR && network++ < NETWORK_TRIES) {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (/^manifest/.test(d.details)) h.loadSource(url); // startLoad() alone never asks for the playlist again
        else h.startLoad();
      }, 1500);
      return;
    }
    if (d.type === Ctor.ErrorTypes.MEDIA_ERROR) {
      // a rare glitch in a long movie is fine; several in a row means this browser can't decode the stream
      const now = performance.now();
      if (now - mediaAt > 60_000) media = 0;
      mediaAt = now;
      if (media++ < MEDIA_TRIES) return h.recoverMediaError();
    }
    fail(played);
  });
}
