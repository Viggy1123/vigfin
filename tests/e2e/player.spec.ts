import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const S = 10_000_000;
const clock = (page: Page) => page.evaluate(() => document.querySelector('video')?.currentTime ?? -1);
const playing = (page: Page, from = 0, timeout = 15_000) => expect.poll(() => clock(page), { timeout }).toBeGreaterThan(from + 0.5);

test('plays, and saves the position when leaving the page', async ({ page, server }) => {
  await page.goto('/item/m1');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await playing(page);
  await page.evaluate(() => (document.querySelector('video')!.currentTime = 60));
  await playing(page, 60);
  await page.goBack();
  await expect.poll(() => server.calls('/Sessions/Playing/Stopped').length).toBe(1);
  expect(server.calls('/Sessions/Playing/Stopped')[0].body.PositionTicks).toBeGreaterThan(60 * S);
  // and the page it returns to knows about it
  await expect(page.getByRole('button', { name: 'Resume 1m' })).toBeVisible();
});

test('saves the position when the tab closes', async ({ page, server }) => {
  await page.goto(`/play/m1?t=${40 * S}`);
  await playing(page, 40);
  await page.goto('about:blank');
  await expect.poll(() => server.calls('/Sessions/Playing/Stopped').length).toBe(1);
  expect(server.calls('/Sessions/Playing/Stopped')[0].body.PositionTicks).toBeGreaterThan(40 * S);
});

test('never reports position 0 while a resumed video is still loading', async ({ page, server }) => {
  await page.goto(`/play/m1?t=${50 * S}`);
  await playing(page, 50);
  await page.goBack();
  await expect.poll(() => server.calls(/^\/Sessions\/Playing/).length).toBeGreaterThan(1);
  for (const c of server.calls(/^\/Sessions\/Playing/)) expect(c.body.PositionTicks).toBeGreaterThanOrEqual(50 * S);
});

test('going back before the video has loaded leaves nothing playing', async ({ page, server }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { played: HTMLMediaElement[] };
    w.played = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      w.played.push(this);
      return play.call(this);
    };
  });
  await page.goto('/item/m1');
  server.options.playbackDelay = 800;
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => server.calls(/PlaybackInfo/).length).toBe(1);
  await page.goBack();
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => (window as unknown as { played: HTMLMediaElement[] }).played.filter((v) => !v.paused).length)).toBe(0);
});

test('switching the audio track asks the server for that track', async ({ page, server }) => {
  await page.goto('/play/m1');
  await playing(page);
  server.forget();
  await page.mouse.move(400, 400);
  await page.getByRole('button', { name: 'Audio track' }).click();
  await page.getByRole('button', { name: 'French' }).click();
  await expect.poll(() => server.calls('/hls/stream.m3u8').length).toBe(1);
  expect(server.calls('/hls/stream.m3u8')[0].query.get('AudioStreamIndex')).toBe('2');
  await playing(page, 1);
});

test('a file the browser cannot decode is converted instead', async ({ page, server }) => {
  server.options.brokenFile = true;
  await page.goto('/play/m1');
  await playing(page);
  expect(server.calls(/PlaybackInfo/).map((c) => c.body.AllowVideoStreamCopy)).toEqual([true, false]);
  await expect(page.locator('.player__error')).toHaveCount(0);
});

test('a damaged piece of video does not leave the player paused', async ({ page, server }) => {
  server.options.glitch = true;
  // what the video went through, shown when this fails
  const story: string[] = [];
  page.on('console', (m) => /^(VIDEO|Vigfin)/.test(m.text()) && story.push(m.text()));
  await page.addInitScript(() => {
    for (const e of ['play', 'playing', 'pause', 'error', 'emptied', 'loadedmetadata', 'seeking', 'seeked', 'waiting'])
      document.addEventListener(
        e,
        ({ target: v }) => v instanceof HTMLVideoElement && console.log('VIDEO', Math.round(performance.now()), e, v.currentTime, v.paused ? 'paused' : '', v.buffered.length ? `${v.buffered.start(0)}-${v.buffered.end(v.buffered.length - 1)}` : 'empty', v.error?.message ?? ''),
        true,
      );
  });
  await page.goto('/play/m1');
  await playing(page);
  await page.mouse.move(400, 400);
  await page.getByRole('button', { name: 'Audio track' }).click();
  await page.getByRole('button', { name: 'French' }).click(); // comes as a stream
  await playing(page, 13, 20_000).catch(async (e: Error) => {
    throw new Error(`${e.message}\n${story.join('\n')}\n${await page.locator('.player__error').allTextContents()}`);
  });
  expect(await page.evaluate(() => document.querySelector('video')!.paused)).toBe(false);
  await expect(page.locator('.player__error')).toHaveCount(0);
});

test('the last episode of a season continues with the next season', async ({ page, server }) => {
  server.setUserData('ann', 'a-s2e1', { Played: true }); // seen before: still the next one
  await page.goto('/play/a-s1e2');
  await playing(page);
  await page.evaluate(() => (document.querySelector('video')!.currentTime = 118));
  await expect(page).toHaveURL(/\/play\/a-s2e1/, { timeout: 15_000 });
  await playing(page);
  await expect.poll(() => server.calls('/Sessions/Playing/Stopped').map((c) => c.body.ItemId)).toEqual(['a-s1e2']);
});

test('an unreachable server shows an error, and Retry recovers', async ({ page, server }) => {
  server.options.status = { PlaybackInfo: 500 };
  await page.goto('/play/m1');
  await expect(page.locator('.player__error')).toBeVisible();
  server.options.status = {};
  await page.getByRole('button', { name: 'Retry' }).click();
  await playing(page);
});

test('Back on a player opened from a link goes Home', async ({ page }) => {
  await page.goto('/play/m1');
  await playing(page);
  await page.mouse.move(400, 400);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
});

test('volume boost makes it louder than 100%, and the volume and mute still work', async ({ page }) => {
  // listen in on what goes to the speakers
  await page.addInitScript(() => {
    const w = window as unknown as { peak(): number; contexts: AudioContext[] };
    w.contexts = [];
    let ear: AnalyserNode | undefined;
    const connect = AudioNode.prototype.connect as (this: AudioNode, ...a: unknown[]) => AudioNode;
    AudioNode.prototype.connect = function (this: AudioNode, ...a: unknown[]) {
      if (a[0] instanceof AudioDestinationNode) {
        w.contexts.push(this.context as AudioContext);
        ear = this.context.createAnalyser();
        ear.fftSize = 32768;
        connect.call(this, ear);
      }
      return connect.apply(this, a);
    } as typeof AudioNode.prototype.connect;
    w.peak = () => {
      if (!ear) return -1;
      const d = new Float32Array(ear.fftSize);
      ear.getFloatTimeDomainData(d);
      return d.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
    };
  });
  const peak = () => page.evaluate(() => (window as unknown as { peak(): number }).peak());
  const boost = async (to: string) => {
    await page.mouse.move(400, 400);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /Volume Boost/ }).click();
    await page.getByRole('button', { name: to, exact: true }).click();
    await page.waitForTimeout(1200);
  };
  await page.goto('/item/m1');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await playing(page);
  // untouched until somebody asks for it
  expect(await peak()).toBe(-1);
  await boost('200%');
  const two = await peak();
  expect(two).toBeGreaterThan(0.01);
  await boost('800%');
  const eight = await peak();
  expect(eight).toBeGreaterThan(two * 1.3);
  expect(eight).toBeLessThanOrEqual(1);
  const at = await clock(page);
  await playing(page, at);

  await page.keyboard.press('m');
  await expect.poll(peak).toBeLessThan(0.001);
  await page.keyboard.press('m');
  await expect.poll(peak).toBeGreaterThan(two);
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowDown');
  await expect.poll(peak).toBeLessThan(eight * 0.6);

  // leaving the player lets go of the sound, and the next video is still boosted
  await page.keyboard.press('Escape');
  const states = () => page.evaluate(() => (window as unknown as { contexts: AudioContext[] }).contexts.map((c) => c.state));
  await expect.poll(states).toEqual(['closed']);
  await page.getByRole('button', { name: /^(Play|Resume)/ }).first().click();
  await playing(page);
  await expect.poll(states).toEqual(['closed', 'running']);
});
