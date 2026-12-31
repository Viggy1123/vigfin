import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const S = 10_000_000;
const TV = { Id: 'session-9', DeviceId: 'tv-1', DeviceName: 'Living room TV', Client: 'Vigfin TV', UserId: 'ann', SupportsRemoteControl: true, PlayableMediaTypes: ['Video'] };
const clock = (page: Page) => page.evaluate(() => document.querySelector('video')?.currentTime ?? -1);

test.describe('a TV with Vigfin open (Firefox, Chrome)', () => {
  const choose = async (page: Page, name: string) => {
    await page.getByRole('button', { name: 'Play on a TV' }).click();
    await page.getByRole('button', { name }).click();
  };

  test('chosen on Home, it gets the movie, and the choice survives a reload', async ({ page, server }) => {
    server.options.sessions = [TV];
    await page.goto('/');
    await choose(page, 'Living room TV');
    await page.reload();
    await expect(page.getByRole('button', { name: 'Play on a TV' })).toHaveAttribute('title', 'Movies play on Living room TV');
    await page.goto('/item/m1');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(() => server.calls('/Sessions/session-9/Playing').length).toBe(1);
    expect(server.calls('/Sessions/session-9/Playing')[0].query.get('itemIds')).toBe('m1');
    await expect(page.getByText('Playing on Living room TV')).toBeVisible();
    await expect(page).toHaveURL(/\/item\/m1$/);
    expect(server.calls(/PlaybackInfo/)).toHaveLength(0);
    // and back to normal
    await choose(page, 'This device');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(() => clock(page)).toBeGreaterThan(0.5);
    expect(server.calls('/Sessions/session-9/Playing')).toHaveLength(1);
  });

  test('switched off, it says so and offers to play here', async ({ page, server }) => {
    server.options.sessions = [TV];
    await page.goto('/');
    await choose(page, 'Living room TV');
    server.options.sessions = [];
    await page.goto(`/play/m1?t=${40 * S}`);
    await expect(page.getByRole('alert')).toContainText("Living room TV isn't open");
    server.options.sessions = [{ ...TV, Id: 'session-10' }]; // switched on again: same TV, new session
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect.poll(() => server.calls('/Sessions/session-10/Playing').length).toBe(1);
    expect(server.calls('/Sessions/session-10/Playing')[0].query.get('startPositionTicks')).toBe(String(40 * S));
    await expect(page).toHaveURL(/\/$/);

    server.options.sessions = [];
    await page.goto(`/play/m1?t=${40 * S}`);
    await page.getByRole('button', { name: 'Play here' }).click();
    await expect.poll(() => clock(page)).toBeGreaterThan(40);
  });
});

test.describe('AirPlay (a pretend Safari)', () => {
  // Like Safari on a Mac: the TV belongs to one video element, the list only opens once that has loaded something, and
  // every change of what plays drops the TV for a moment.
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const p = HTMLVideoElement.prototype as any;
      const w = window as any;
      const say = (v: any, on: boolean) => {
        if (!!v.wireless === on) return;
        v.wireless = on;
        v.dispatchEvent(new Event('webkitcurrentplaybacktargetiswirelesschanged'));
      };
      Object.defineProperty(p, 'webkitCurrentPlaybackTargetIsWireless', { get() { return !!this.wireless; } });
      p.webkitShowPlaybackTargetPicker = function () {
        if (this.readyState < 1) return;
        w.tvOf = w.tvOf === this ? null : this;
        setTimeout(() => say(this, w.tvOf === this));
      };
      document.addEventListener('emptied', (e) => say(e.target, false), true);
      document.addEventListener('canplay', (e) => w.tvOf === e.target && setTimeout(() => say(e.target, true), 200), true);
    });
  });
  const button = (page: Page) => page.locator('.nav').getByRole('button', { name: 'AirPlay' });
  const wireless = (page: Page) => page.evaluate(() => [...document.querySelectorAll('video')].map((v) => (v as any).wireless && !v.paused && !v.currentSrc.includes('airplay.mp4')));
  const loaded = (page: Page) => expect.poll(() => page.evaluate(() => document.querySelector('video')?.readyState ?? 0)).toBeGreaterThan(0);

  test('the TV chosen on Home gets the movie, and the next one', async ({ page, server }) => {
    await page.goto('/');
    await loaded(page);
    await button(page).click();
    await expect(button(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('TV connected')).toBeVisible();
    for (const id of ['m0', 'm1']) {
      server.forget();
      await page.locator(`a[href="/item/${id}"]`).first().click();
      await page.getByRole('button', { name: /^(Play|Resume)/ }).first().click();
      await expect.poll(() => wireless(page)).toEqual([true]);
      await expect.poll(() => clock(page)).toBeGreaterThan(2);
      // made for the TV right away, and only once
      const asked = server.calls(/PlaybackInfo/);
      expect(asked).toHaveLength(1);
      expect(asked[0].body.DeviceProfile.SubtitleProfiles[0].Method).toBe('Hls');
      await page.goBack();
      await page.goBack();
      await page.waitForTimeout(1000);
      await expect(button(page)).toHaveAttribute('aria-pressed', 'true');
      expect(await page.evaluate(() => document.querySelectorAll('video').length)).toBe(1);
    }
  });

  test('switching the TV off in the player carries on here', async ({ page }) => {
    await page.goto('/');
    await loaded(page);
    await button(page).click();
    await expect(button(page)).toHaveAttribute('aria-pressed', 'true');
    await page.locator('a[href="/item/m1"]').first().click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(() => wireless(page)).toEqual([true]);
    await expect.poll(() => clock(page)).toBeGreaterThan(2);
    await page.mouse.move(400, 400);
    await page.getByRole('button', { name: 'AirPlay' }).click();
    await expect.poll(() => wireless(page)).toEqual([false]);
    await page.waitForTimeout(2500);
    await expect.poll(() => clock(page)).toBeGreaterThan(3);
    await expect(page.locator('.player__error')).toHaveCount(0);
    await page.goBack();
    await page.goBack();
    await expect(button(page)).toHaveAttribute('aria-pressed', 'false');
  });

  test('without a TV, movies play here as before', async ({ page }) => {
    await page.goto('/item/m1');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(() => clock(page)).toBeGreaterThan(0.5);
    await page.goBack();
    await expect.poll(() => page.evaluate(() => { const v = document.querySelector('video')!; return v.paused && v.currentSrc.endsWith('/airplay.mp4'); })).toBe(true);
  });
});
