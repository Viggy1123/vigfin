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

test('a glitch before the restarted video is back at its spot does not lose the spot', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const h = new Hls();
  vi.spyOn(h, 'recoverMediaError').mockImplementation(() => {});
  const load = vi.spyOn(h, 'startLoad').mockImplementation(() => {});
  let time = 7.6;
  const video = document.createElement('video');
  Object.defineProperty(video, 'currentTime', { get: () => time });
  Object.defineProperty(video, 'error', { get: () => ({ code: 3, message: '' }) });
  video.play = vi.fn(async () => {});
  recoverHls(h as never, Hls as never, 'x', vi.fn());
  h.trigger(Hls.Events.MEDIA_ATTACHING, { media: video });
  video.dispatchEvent(new Event('error'));
  expect(load).toHaveBeenLastCalledWith(7.6);
  time = 0;
  video.dispatchEvent(new Event('error'));
  expect(load).toHaveBeenLastCalledWith(9.6); // past the broken part
});

test('a glitch in a hole between two pieces carries on from the next piece', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const h = new Hls();
  vi.spyOn(h, 'recoverMediaError').mockImplementation(() => {});
  const load = vi.spyOn(h, 'startLoad').mockImplementation(() => {});
  const fragments = [{ start: 0, end: 6 }, { start: 7, end: 13 }, { start: 13, end: 19 }];
  Object.defineProperty(h, 'levels', { value: [{ details: { fragments } }] });
  let time = 4;
  const video = document.createElement('video');
  Object.defineProperty(video, 'currentTime', { get: () => time });
  Object.defineProperty(video, 'error', { get: () => ({ code: 3, message: '' }) });
  recoverHls(h as never, Hls as never, 'x', vi.fn());
  h.trigger(Hls.Events.MEDIA_ATTACHING, { media: video });
  video.dispatchEvent(new Event('error'));
  expect(load).toHaveBeenLastCalledWith(4);
  time = 6.66;
  video.dispatchEvent(new Event('error'));
  expect(load).toHaveBeenLastCalledWith(7.1);
});
