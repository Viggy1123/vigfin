import type { HlsConfig } from 'hls.js';
import { recoverHls } from '../lib/hlsErrors';
import { watchShift } from '../lib/movieClock';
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
    watchShift(v);
    v.src = o.url;
    v.play().catch(() => {});
  };

  const playJs = async () => {
    const { default: HlsCtor } = await import('hls.js/dist/hls.light.mjs');
    if (dead) return;
    const h = new HlsCtor({ startPosition: o.startAt || -1, maxBufferLength: 30, backBufferLength: 10, enableWorker: true, ...o.config });
    undo = () => h.destroy();
    watchShift(v, h);
    recoverHls(h, HlsCtor, o.url, (played) => fail('Playback stopped.', played));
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
