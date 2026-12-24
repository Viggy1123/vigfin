import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

async function fakeYouTube(page: Page) {
  const asked: string[] = [];
  await page.route('https://www.youtube-nocookie.com/**', (r) => {
    const id = new URL(r.request().url()).pathname.split('/').pop()!;
    asked.push(id);
    const event = id.startsWith('good') ? "{event:'onStateChange',info:1}" : "{event:'onError',info:150}";
    return r.fulfill({ contentType: 'text/html', body: `<body style="background:#264"><script>window.got=[];addEventListener('message',(e)=>{const m=JSON.parse(e.data);if(m.func)got.push(m.func);if(m.event==='listening')parent.postMessage(JSON.stringify(${event}),'*')})</script>` });
  });
  return asked;
}
const inTrailer = (page: Page, fn: string) => page.frames().find((f) => /youtube/.test(f.url()))!.evaluate(fn);

/** Something to continue, so Home starts on a card. */
test.beforeEach(async ({ server, page }) => {
  server.setUserData('ann', 'm20', { PlaybackPositionTicks: 100, PlayedPercentage: 10 });
  await page.route('https://www.youtube-nocookie.com/**', (r) => r.fulfill({ contentType: 'text/html', body: '' }));
});

test('TV app: "Because you watched" is on Home and the remote gets to it', async ({ page, server }) => {
  server.setUserData('ann', 'm50', { Played: true });
  await page.goto('/tv/');
  const row = page.locator('.row', { hasText: 'Because you watched Movie 050' });
  await expect(row).toHaveCount(1);
  for (let i = 0; i < 8 && !(await row.locator('.card:focus').count()); i++) await page.keyboard.press('ArrowDown');
  await expect(row.locator('.card').first()).toBeFocused();
  await expect(row.locator('.card__t', { hasText: 'Movie 050' })).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/tv\/item\/m/);
  await expect(page.locator('.btn--play')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(row.locator('.card').first()).toBeFocused();
});

test('TV app: rows that arrive late do not move the card that has focus', async ({ page, server }) => {
  server.setUserData('ann', 'm50', { Played: true });
  server.setUserData('ann', 'm7', { Likes: true });
  await page.route('**/smart/because', async (r) => {
    await new Promise((ok) => setTimeout(ok, 1500));
    await r.continue();
  });
  await page.goto('/tv/');
  const mine = page.locator('.row', { hasText: 'Watchlist' }).locator('.card').first();
  await expect(mine).toBeVisible();
  for (let i = 0; i < 6 && !(await page.locator('.row:has(:focus)', { hasText: 'Watchlist' }).count()); i++) await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(500);
  const before = (await page.locator('.card:focus').boundingBox())!.y;
  await expect(page.locator('.row', { hasText: 'Because you watched' })).toHaveCount(1);
  await page.waitForTimeout(600);
  expect(Math.abs((await page.locator('.card:focus').boundingBox())!.y - before)).toBeLessThan(3);
});

test('TV app: Home still works when the picks service is down', async ({ page }) => {
  await page.route('**/smart/**', (r) => r.fulfill({ status: 502 }));
  await page.goto('/tv/');
  await expect(page.locator('.card').first()).toBeFocused();
  await expect(page.getByText(/Because you watched/)).toHaveCount(0);
});

test('TV app: a description finds titles here and titles to request', async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: 'connect.sid', value: 'abc', url: baseURL! }]);
  await page.goto('/tv/search');
  await page.getByRole('button', { name: '90s heist movies' }).waitFor();
  await page.keyboard.type('heist movies from 2003');
  const mine = page.locator('.row', { hasText: 'In your library: 2003 · Heist · Movies' });
  await expect(mine.locator('.card__t')).toHaveText(['Movie 003', 'Movie 028']);
  await expect(page.locator('.row', { hasText: 'Request something that fits' }).locator('.card').first()).toBeAttached();
  await expect(page.getByText('Request something new')).toHaveCount(0);
});

test('TV app: a trailer plays behind the title after a pause, silently, and can be switched off', async ({ page }) => {
  const asked = await fakeYouTube(page);
  await page.goto('/tv/');
  await expect(page.locator('.hero .trailer--on')).toHaveCount(1, { timeout: 8000 });
  expect(asked).toEqual(['good0000020']);
  expect(await inTrailer(page, 'window.got')).not.toContain('unMute');
  await page.goto('/tv/settings');
  await page.getByRole('switch', { name: 'Play trailers: On' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('switch', { name: 'Play trailers: Off' })).toBeFocused();
  await page.goto('/tv/');
  await expect(page.locator('.card').first()).toBeFocused();
  await page.waitForTimeout(3500);
  expect(asked).toHaveLength(1);
});

test('TV app: the trailer button plays full screen with sound, and Back returns to it', async ({ page }) => {
  await fakeYouTube(page);
  await page.goto('/tv/item/m2');
  const button = page.getByRole('button', { name: 'Trailer', exact: true });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.ts .trailer--on')).toHaveCount(1);
  await expect.poll(() => inTrailer(page, 'window.got')).toContain('unMute');
  await page.keyboard.press('Escape');
  await expect(page.locator('.ts')).toHaveCount(0);
  await expect(button).toBeFocused();
  await expect(page).toHaveURL(/item\/m2/);
  // one that is gone says so
  await page.goto('/tv/item/m1');
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText("can't be played here")).toBeVisible();
});
