import { expect, test } from './fixtures';

test('TV app: remote opens a movie, plays it, and Back saves the position', async ({ page, server }) => {
  await page.goto('/tv/');
  await expect(page.locator('.card').first()).toBeVisible();
  await page.goto('/tv/item/m1');
  await expect(page.locator('.btn--play')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => document.querySelector('video')?.currentTime ?? 0), { timeout: 15_000 }).toBeGreaterThan(1.2);
  await page.keyboard.press('Escape'); // hides the controls
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/tv\/item\/m1/);
  await expect.poll(() => server.calls('/Sessions/Playing/Stopped').length).toBe(1);
  expect(server.calls('/Sessions/Playing/Stopped')[0].body.PositionTicks).toBeGreaterThan(0);
});

test('TV app: a file the TV cannot decode is converted instead', async ({ page, server }) => {
  server.options.brokenFile = true;
  await page.goto('/tv/play/m1');
  await expect.poll(() => page.evaluate(() => document.querySelector('video')?.currentTime ?? 0), { timeout: 15_000 }).toBeGreaterThan(0.5);
  expect(server.calls(/PlaybackInfo/).map((c) => c.body.AllowVideoStreamCopy)).toEqual([true, false]);
});

test('TV app: a library starts on its first poster, and a filter keeps focus on its button', async ({ page }) => {
  await page.goto('/tv/library/lib-movies');
  await expect(page.locator('.grid .card').first()).toBeFocused();
  await page.keyboard.press('ArrowUp');
  const filter = page.getByRole('button', { name: 'Unwatched only' });
  await filter.focus();
  await page.keyboard.press('Enter');
  await expect(filter).toHaveClass(/btn--on/);
  await expect(page.locator('.grid .card').first()).toBeVisible();
  await expect(filter).toBeFocused();
});

test('TV app: a genre filter, and favorites next to the watchlist', async ({ page, server }) => {
  server.setUserData('ann', 'm7', { IsFavorite: true });
  await page.goto('/tv/library/lib-movies');
  await page.getByRole('button', { name: 'Genre' }).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('.head__n')).toHaveText('40');
  await page.goto('/tv/watchlist');
  await page.getByRole('button', { name: 'Favorites' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.grid .card')).toHaveCount(1);
});

test('TV app: a show can be requested one season at a time', async ({ page, server }) => {
  await page.goto('/tv/discover/tv/5');
  await expect(page.getByRole('button', { name: 'Request' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect.poll(() => server.calls('/request').find((c) => c.method === 'POST')?.body.seasons).toEqual([2]);
});
