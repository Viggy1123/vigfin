import type { Browser, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import type { TestServer } from './server';

/** Another person, in a browser of their own. */
async function friend(browser: Browser, server: TestServer, name: string, opts: Parameters<Browser['newContext']>[0] = {}) {
  const ctx = await browser.newContext({ baseURL: server.url, viewport: { width: 1000, height: 700 }, serviceWorkers: 'block', ...opts });
  await ctx.addInitScript((n) => localStorage.setItem('vigfin.session', JSON.stringify({ token: `token-${n}`, userId: n, userName: n })), name);
  return ctx.newPage();
}
const video = (p: Page) => p.evaluate(() => ({ t: document.querySelector('video')?.currentTime ?? -1, paused: document.querySelector('video')?.paused ?? true, at: Date.now() }));
/** Seconds between two players, corrected for asking them at different moments. */
async function apart(a: Page, b: Page) {
  const [x, y] = [await video(a), await video(b)];
  return Math.abs(x.t - y.t - (x.paused ? 0 : (x.at - y.at) / 1000));
}
const inStep = (a: Page, b: Page) =>
  expect
    .poll(async () => ((await video(a)).paused || (await video(b)).paused ? 99 : apart(a, b)), { timeout: 20_000 })
    .toBeLessThan(0.2);
const code = async (p: Page) => (await p.locator('.pp__code').innerText()).replace(/\D/g, '');
/** ann starts a party on the page of `item`, bob joins by link, and ann presses play. */
async function party(page: Page, browser: Browser, server: TestServer, item = 'm1') {
  await page.goto(`/item/${item}`);
  await page.getByRole('button', { name: 'Start a watch party' }).click();
  await expect(page.locator('.pp')).toBeVisible();
  const c = await code(page);
  const bob = await friend(browser, server, 'bob');
  await bob.goto(`/party/${c}`);
  await expect(bob.getByText('ann invited you to a watch party')).toBeVisible();
  await bob.getByRole('button', { name: 'Join and watch' }).click();
  await expect(page.getByText('Everyone is ready. Press play to start')).toBeVisible();
  expect((await video(page)).paused).toBe(true);
  await page.keyboard.press('k');
  await inStep(page, bob);
  return { bob, c };
}

test('friends watch in step: play, pause, seek, chat and reactions', async ({ page, browser, server }) => {
  const { bob } = await party(page, browser, server);
  // bob pauses: ann stops at the same frame
  await bob.locator('video').click();
  await expect.poll(async () => (await video(page)).paused).toBe(true);
  await expect.poll(() => apart(page, bob)).toBeLessThan(0.05);
  await expect(page.getByText(/bob paused at/).first()).toBeVisible();
  await bob.locator('video').click();
  await inStep(page, bob);
  // ann skips ahead
  await page.keyboard.press('l');
  await expect.poll(async () => (await video(bob)).t).toBeGreaterThan(29);
  await inStep(page, bob);
  // typing "k" or a space must not pause the movie
  await page.getByPlaceholder('Say something').fill('');
  await page.getByPlaceholder('Say something').pressSequentially('kick back');
  await page.keyboard.press('Enter');
  await expect(bob.locator('.pp__msg', { hasText: 'kick back' })).toBeVisible();
  expect((await video(page)).paused).toBe(false);
  await bob.getByRole('button', { name: 'React 🍿' }).click();
  await expect(page.locator('.pov__floats span', { hasText: '🍿' })).toBeVisible();
  await bob.context().close();
});

test('the next episode opens for everyone', async ({ page, browser, server }) => {
  const { bob } = await party(page, browser, server, 'a-s1e1');
  await page.evaluate(() => (document.querySelector('video') as HTMLVideoElement).focus());
  await server.party(await code(page))!.command([...server.party(await code(page))!.people.keys()][0], { t: 'seek', pos: 116 });
  await expect(bob).toHaveURL(/a-s1e2/, { timeout: 20_000 });
  await expect(page).toHaveURL(/a-s1e2/);
  await inStep(page, bob);
  await bob.context().close();
});

test('a dropped connection: the movie keeps playing, and both are in step after it returns', async ({ page, browser, server }) => {
  const { bob, c } = await party(page, browser, server);
  server.cutParty(true);
  await expect(page.getByText('Reconnecting to the party')).toBeVisible();
  await page.waitForTimeout(3000);
  expect((await video(page)).paused).toBe(false);
  expect(await apart(page, bob)).toBeLessThan(0.3);
  server.cutParty(false);
  await expect(page.getByText('Reconnecting to the party')).toBeHidden({ timeout: 15_000 });
  await expect.poll(() => server.party(c)!.online().length, { timeout: 15_000 }).toBe(2);
  await page.keyboard.press('k');
  await expect.poll(async () => (await video(bob)).paused).toBe(true);
  await bob.context().close();
});

test('when one person buffers, the others wait, and nobody misses anything', async ({ page, browser, server }) => {
  const { bob } = await party(page, browser, server);
  // bob's video runs dry
  await bob.evaluate(() => {
    const v = document.querySelector('video')!;
    Object.defineProperty(v, 'readyState', { configurable: true, get: () => 2 });
  });
  await expect(page.getByText('Waiting for bob', { exact: true })).toBeVisible({ timeout: 10_000 });
  expect((await video(page)).paused).toBe(true);
  await bob.evaluate(() => delete (document.querySelector('video') as unknown as { readyState?: number }).readyState);
  await inStep(page, bob);
  await bob.context().close();
});

test('reloading the page, or leaving the player and coming back, keeps the seat', async ({ page, browser, server }) => {
  const { bob, c } = await party(page, browser, server);
  await bob.reload();
  await inStep(page, bob);
  expect(server.party(c)!.members()).toHaveLength(2);
  await page.goBack();
  await expect(page.locator('.pbar')).toBeVisible();
  expect((await video(bob)).paused).toBe(false);
  await page.getByRole('button', { name: 'Back to it' }).click();
  await inStep(page, bob);
  await bob.context().close();
});

test('the host can lock the controls, and end the party for everyone', async ({ page, browser, server }) => {
  const { bob } = await party(page, browser, server);
  await page.getByRole('button', { name: /People and settings/ }).click();
  await page.getByLabel('Everyone can pause and skip').uncheck();
  await bob.getByRole('button', { name: /People and settings/ }).click();
  await expect(bob.getByText('ann changed the party settings')).toBeAttached();
  await bob.locator('video').click();
  await expect(bob.getByText('Only ann can control this party')).toBeVisible();
  expect((await video(page)).paused).toBe(false);
  await page.getByRole('button', { name: 'End for everyone' }).click();
  await expect(bob.getByText('The watch party has ended.')).toBeVisible();
  await expect(bob.locator('.pp')).toHaveCount(0);
  await bob.context().close();
});

test('a TV joins with the code, and a phone chats next to it', async ({ page, browser, server }) => {
  const { bob, c } = await party(page, browser, server);
  const tv = await friend(browser, server, 'cat', { viewport: { width: 1920, height: 1080 } });
  await tv.goto('/tv/party');
  await expect(tv.locator('.pkb')).toBeVisible();
  await tv.keyboard.type(c);
  await inStep(page, tv);
  await tv.keyboard.press('Space');
  await expect.poll(async () => (await video(page)).paused).toBe(true);
  await tv.keyboard.press('Space');
  await inStep(page, tv);
  const phone = await friend(browser, server, 'cat', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await phone.goto('/party');
  await phone.getByRole('button', { name: /Rejoin/ }).click();
  await phone.getByRole('button', { name: 'Chat only' }).click();
  await phone.getByPlaceholder('Say something').fill('hi from the couch');
  await phone.keyboard.press('Enter');
  await expect(tv.locator('.pov__bubble', { hasText: 'hi from the couch' })).toBeVisible();
  for (const p of [bob, tv, phone]) await p.context().close();
});

test('a wrong code says so', async ({ page }) => {
  await page.goto('/party');
  await page.getByPlaceholder('Party code').fill('123456');
  await page.getByRole('button', { name: 'Join' }).click();
  await expect(page.getByText('That watch party is over, or the code is wrong.')).toBeVisible();
});

test('an invited friend who is not signed in lands in the party after signing in', async ({ page, browser, server }) => {
  await page.goto('/item/m1');
  await page.getByRole('button', { name: 'Start a watch party' }).click();
  const c = await code(page);
  const ctx = await browser.newContext({ baseURL: server.url, serviceWorkers: 'block' });
  const dan = await ctx.newPage();
  await dan.goto(`/party/${c}`);
  await dan.getByLabel('User', { exact: true }).fill('dan');
  await dan.getByLabel('Password').fill('pw');
  await dan.keyboard.press('Enter');
  await expect(dan.getByText('ann invited you to a watch party')).toBeVisible();
  await ctx.close();
});
