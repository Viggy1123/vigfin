import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const catalogCalls = (server: { calls: (p: string) => { query: URLSearchParams }[] }) => server.calls('/Items').filter((c) => c.query.get('fields')?.includes('Tags'));

/** Stands in for YouTube's player: videos named "good..." play, others report an error. */
async function fakeYouTube(page: Page) {
  const asked: { id: string; referer?: string }[] = [];
  await page.route(/youtube-nocookie\.com/, (r) => {
    const id = new URL(r.request().url()).pathname.split('/').pop()!;
    asked.push({ id, referer: r.request().headers().referer });
    const answer = id.startsWith('good') ? { event: 'infoDelivery', info: { playerState: 1 } } : { event: 'onError', info: 150 };
    return r.fulfill({
      contentType: 'text/html',
      body: `<script>window.got=[];addEventListener('message',e=>{const m=JSON.parse(e.data);got.push(m.func||m.event);if(m.event==='listening')parent.postMessage(${JSON.stringify(JSON.stringify(answer))},'*')})</script>`,
    });
  });
  return asked;
}

test('Home looks through the library only when someone scrolls to "Because you watched"', async ({ page, server }) => {
  server.setUserData('ann', 'm0', { Played: true });
  server.setUserData('ann', 'm50', { Played: true });
  await page.setViewportSize({ width: 1280, height: 400 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Recently Added Movies/ })).toBeVisible();
  await page.waitForTimeout(800);
  expect(catalogCalls(server)).toHaveLength(0);
  await page.mouse.move(600, 300);
  for (let i = 0; i < 10; i++) {
    await page.mouse.wheel(0, 150);
    await page.waitForTimeout(100);
  }
  const row = page.locator('.row', { hasText: 'Because you watched Movie 000' });
  await expect(row.locator('.card__title').first()).toBeAttached();
  const other = page.locator('.row', { hasText: 'Because you watched Movie 050' });
  await expect(other.locator('.card__title').first()).toBeAttached();
  const names = [...(await row.locator('.card__title').allTextContents()), ...(await other.locator('.card__title').allTextContents())];
  expect(new Set(names).size).toBe(names.length);
  expect(names).not.toContain('Movie 000');
  expect(names).not.toContain('Movie 050');
  expect(catalogCalls(server)).toHaveLength(1);
});

test('someone new sees no empty "Because you watched" row', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Recently Added Movies/ })).toBeVisible();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect(page.getByRole('heading', { name: /My Requests/ })).toBeVisible();
  await expect(page.getByText(/Because you watched/)).toHaveCount(0);
});

test('a description finds what is in the library and what can be requested', async ({ page, server }) => {
  await page.goto('/search');
  await page.getByRole('searchbox').fill('heist movies from 2003');
  const mine = page.locator('.row', { hasText: 'In your library: 2003 · Heist · Movies' });
  await expect(mine.locator('.card__title')).toHaveText(['Movie 003', 'Movie 028']);
  await expect(page.locator('.row', { hasText: 'Request something that fits' }).locator('.card').first()).toBeVisible();
  const asked = server.calls('/discover/movies').at(-1)!.query;
  expect(Object.fromEntries(asked)).toMatchObject({ keywords: '7|7|7', primaryReleaseDateGte: '2003-01-01', primaryReleaseDateLte: '2003-12-31' });
  await expect(page.getByText('Request something new')).toHaveCount(0);
  // a title is still just a title
  await page.getByRole('searchbox').fill('spidermans');
  await expect(page.getByRole('link', { name: "Spider-Man's Test" })).toBeVisible();
  await expect(page.getByText('In your library:')).toHaveCount(0);
});

test('a description can name an actor, and says when nothing fits', async ({ page }) => {
  await page.goto('/search?q=' + encodeURIComponent('comedies with pat actor'));
  await expect(page.locator('.row', { hasText: 'Comedy · With Pat Actor' }).locator('.card__title')).toHaveText(['Movie 000']);
  await page.goto('/search?q=' + encodeURIComponent('zombie westerns'));
  await expect(page.getByText('Nothing in your library fits Western · Zombies.')).toBeVisible();
});

test('people are found by name', async ({ page }) => {
  await page.goto('/search?q=pat');
  await expect(page.locator('.row', { hasText: 'People' }).locator('.card__title')).toHaveText('Pat Actor');
});

for (const theme of ['vig', 'disney', 'netflix', 'prime'])
  test(`the sound button can be reached and used at a normal pace (${theme})`, async ({ page }) => {
    const asked = await fakeYouTube(page);
    await page.addInitScript((t) => localStorage.setItem('vigfin.theme', t), theme);
    await page.goto('/');
    const card = page.locator('.row:has(.card--land)').first().locator('.card').first();
    await card.hover();
    await expect(page.locator('.trailer--on')).toHaveCount(1);
    const sound = page.locator('.trailer__sound');
    const b = (await sound.boundingBox())!;
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    await page.mouse.move(x, y, { steps: 10 });
    await page.waitForTimeout(400); // longer than it takes a preview to close
    await expect(sound).toHaveCount(1);
    await page.mouse.down();
    await page.mouse.move(x - 8, y + 4, { steps: 3 }); // a hand is never quite still
    await page.mouse.up();
    await expect(sound).toHaveAttribute('aria-label', 'Mute trailer');
    // back over the picture: the same trailer goes on
    await page.mouse.move(x - 80, y + 50, { steps: 10 });
    await page.waitForTimeout(1200);
    await expect(sound).toHaveAttribute('aria-label', 'Mute trailer');
    expect(asked).toHaveLength(1);
    await expect(page).toHaveURL(/\/$/);
    // straight out of the card from the button
    await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.move(5, 5);
    await expect(page.locator('.trailer')).toHaveCount(0);
  });

for (const theme of ['vig', 'netflix'])
  test(`a trailer plays on hover and stops after (${theme})`, async ({ page }) => {
    const asked = await fakeYouTube(page);
    await page.addInitScript((t) => localStorage.setItem('vigfin.theme', t), theme);
    await page.goto('/');
    const row = page.locator('.row', { hasText: theme === 'vig' ? 'Recently Added Movies' : 'New on' });
    await row.locator('.card').nth(2).hover();
    await expect(page.locator('.trailer--on')).toHaveCount(1);
    expect(asked).toEqual([{ id: 'good0000002', referer: expect.stringContaining('http://127.0.0.1') }]);
    await page.locator('.trailer__sound').click();
    await expect(page.locator('.trailer__sound')).toHaveAttribute('aria-label', 'Mute trailer');
    await expect(page).toHaveURL(/\/$/);
    // the message takes a moment to reach the video's own page
    await expect(async () => {
      expect(await page.frames().find((f) => /youtube/.test(f.url()))!.evaluate(() => (window as any).got)).toContain('unMute');
    }).toPass({ timeout: 5000 });
    await page.mouse.move(5, 5);
    await expect(page.locator('.trailer')).toHaveCount(0);
  });

test('a trailer that is gone leaves the picture, and running the mouse along a row loads nothing', async ({ page }) => {
  const asked = await fakeYouTube(page);
  await page.goto('/');
  const cards = page.locator('.row', { hasText: 'Recently Added Movies' }).locator('.card');
  await cards.nth(0).hover();
  await cards.nth(1).hover();
  await cards.nth(2).hover();
  await cards.nth(1).hover();
  await expect.poll(() => asked.map((a) => a.id)).toEqual(['gone0000001']);
  await page.waitForTimeout(300);
  await expect(page.locator('.trailer')).toHaveCount(0);
});

test('trailers can be switched off', async ({ page }) => {
  const asked = await fakeYouTube(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Account' }).click();
  await page.getByRole('switch', { name: /Trailers on hover: On/ }).click();
  await expect(page.getByRole('switch', { name: /Trailers on hover: Off/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.reload();
  await page.locator('.row', { hasText: 'Recently Added Movies' }).locator('.card').nth(2).hover();
  await page.waitForTimeout(1500);
  expect(asked).toEqual([]);
});
