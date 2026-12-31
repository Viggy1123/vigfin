// @vitest-environment jsdom
import { expect, test, vi } from 'vitest';
import Hls from 'hls.js/dist/hls.light.mjs';
import { recoverHls } from '../../src/lib/hlsErrors';

test('when hls.js restarts after a glitch by itself, the video plays on', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const h = new Hls();
  const restart = vi.spyOn(h, 'recoverMediaError').mockImplementation(() => {});
  const video = document.createElement('video');
  video.play = vi.fn(async () => {});
  const fail = vi.fn();
  recoverHls(h as never, Hls as never, 'x', fail);
  h.trigger(Hls.Events.MEDIA_ATTACHING, { media: video });
  video.dispatchEvent(new Event('playing'));
  h.recoverMediaError(); // what hls.js calls
  expect(restart).toHaveBeenCalledTimes(1);
  expect(video.play).toHaveBeenCalledTimes(1);
  h.recoverMediaError();
  expect(fail).not.toHaveBeenCalled();
  h.recoverMediaError(); // again and again: this browser can't decode it
  expect(fail).toHaveBeenCalledTimes(1);
  expect(restart).toHaveBeenCalledTimes(2);
});
