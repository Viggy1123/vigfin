import type Hls from 'hls.js';
import type { HlsConfig } from 'hls.js';
import { nativeHls } from './platform';

/**
 * Plays a file or HLS stream in a <video>. Samsung and LG sets use their built-in HLS player, everything
 * else uses hls.js; if the first choice fails before anything has played, the other one is tried.
 */
export function attachStream(
  v: HTMLVideoElement,
  o: { url: string; isHls: boolean; startAt?: number; config?: Partial<HlsConfig>; onError: (msg: string) => void },
) {
  let dead = false;
  let hls: Hls | null = null;
  let undo = () => {};
  const mse = 'MediaSource' in window;
  const native = !!v.canPlayType('application/vnd.apple.mpegurl');
  let order: ('native' | 'js')[] = !o.isHls ? ['native'] : nativeHls ? ['native', 'js'] : ['js', 'native'];
  if (o.isHls) order = order.filter((k) => (k === 'js' ? mse : native));

  const fail = (msg: string, played: boolean) => {
    if (dead) return;
    undo();
    if (!played && order.length) next();
    else o.onError(msg);
  };

  const playNative = () => {
    let played = false;
    const meta = () => {
      if (o.startAt) v.currentTime = o.startAt;
    };
    const playing = () => (played = true);
    const err = () => fail('This could not be played on this TV.', played);
    v.addEventListener('loadedmetadata', meta);
    v.addEventListener('playing', playing);
    v.addEventListener('error', err);
    undo = () => {
      v.removeEventListener('loadedmetadata', meta);
      v.removeEventListener('playing', playing);
      v.removeEventListener('error', err);
    };
    v.src = o.url;
    v.play().catch(() => {});
  };

  const playJs = async () => {
    const { default: HlsCtor } = await import('hls.js/dist/hls.light.mjs');
    if (dead) return;
    let retries = 0;
    let recovered = 0;
    let buffered = false;
    const h = new HlsCtor({ startPosition: o.startAt || -1, maxBufferLength: 30, backBufferLength: 10, enableWorker: true, ...o.config });
    hls = h;
    undo = () => {
      h.destroy();
      hls = null;
    };
    h.on(HlsCtor.Events.FRAG_BUFFERED, () => {
      buffered = true;
      retries = 0;
    });
    h.on(HlsCtor.Events.ERROR, (_e, d) => {
      if (!d.fatal) return;
      // a stream that is just starting on the server can take a few seconds to answer
      if (d.type === HlsCtor.ErrorTypes.NETWORK_ERROR && retries++ < 6)
        window.setTimeout(() => {
          if (hls !== h) return;
          if (/^manifest/.test(d.details)) h.loadSource(o.url); // startLoad() alone never asks for the playlist again
          else h.startLoad();
        }, 1500);
      else if (d.type === HlsCtor.ErrorTypes.MEDIA_ERROR && recovered++ < 2) h.recoverMediaError();
      else fail('Playback stopped.', buffered);
    });
    h.loadSource(o.url);
    h.attachMedia(v);
    v.play().catch(() => {});
  };

  function next() {
    const kind = order.shift();
    if (kind === 'js') playJs().catch(() => fail('The player could not load.', false));
    else if (kind === 'native') playNative();
    else o.onError('This TV cannot play this stream.');
  }
  next();

  return () => {
    dead = true;
    undo();
    v.removeAttribute('src');
    v.load();
  };
}
