import { expect, test } from './fixtures';

test('Home shows its rows and leaves the ones further down for later', async ({ page, server }) => {
  await page.setViewportSize({ width: 1280, height: 400 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Recently Added Movies/ })).toBeVisible();
  await page.waitForTimeout(800);
  expect(server.calls(/^\/(movie|tv)\/\d+$/)).toHaveLength(0);
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect(page.getByRole('heading', { name: /My Requests/ })).toBeVisible();
  // rows that fill in above can push it out of sight again, so go to the row itself
  await expect
    .poll(async () => {
      await page.getByRole('heading', { name: /My Requests/ }).scrollIntoViewIfNeeded();
      return server.calls(/^\/movie\/\d+$/).length;
    })
    .toBeGreaterThan(0);
});

test('Back returns to the same spot, sort order and filter in a library', async ({ page }) => {
  await page.goto('/library/lib-movies');
  await page.getByLabel('Sort').selectOption('released');
  await page.getByRole('button', { name: 'Unwatched' }).click();
  await expect(page).toHaveURL(/sort=released&unwatched=1/);
  await page.mouse.move(600, 500);
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(80);
  }
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(2500);
  const spot = await page.evaluate(() => scrollY);
  await page.waitForTimeout(200);
  await page.mouse.click(600, 300); // locator.click() would scroll the page itself
  await expect(page.locator('.detail')).toBeVisible();
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.goBack();
  await expect.poll(() => page.evaluate((s) => Math.abs(scrollY - s), spot)).toBeLessThan(30);
  await expect(page.getByLabel('Sort')).toHaveValue('released');
  await expect(page.locator('.card--poster .card__title').first()).toBeVisible();
});

test('Back returns to the same spot in a row', async ({ page }) => {
  await page.goto('/');
  const row = page.locator('.row', { hasText: 'Recently Added Movies' }).locator('.row__track');
  await row.scrollIntoViewIfNeeded();
  await row.evaluate((el) => (el.scrollLeft = 900));
  await row.locator('.card').nth(6).click();
  await expect(page.locator('.detail')).toBeVisible();
  await page.goBack();
  await expect.poll(() => row.evaluate((el) => el.scrollLeft)).toBe(900);
});

test('search waits for a pause in typing and is still there after Back', async ({ page, server }) => {
  await page.goto('/search');
  await page.getByRole('searchbox').pressSequentially('spidermans', { delay: 40 });
  await expect(page.getByRole('link', { name: "Spider-Man's Test" })).toBeVisible();
  expect(server.calls('/Items').filter((c) => c.query.get('includeItemTypes')?.includes('Movie')).length).toBeLessThanOrEqual(2);
  await page.getByRole('link', { name: "Spider-Man's Test" }).click();
  await expect(page.locator('.detail')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('searchbox')).toHaveValue('spidermans');
  await expect(page.getByRole('link', { name: "Spider-Man's Test" })).toBeVisible();
});

test('going back to another show lists its own episodes', async ({ page }) => {
  await page.goto('/item/show-a');
  await page.getByRole('button', { name: 'Season 2' }).click();
  await expect(page.getByText('A episode 2x1')).toBeVisible();
  await page.locator('.row', { hasText: 'More Like This' }).getByRole('link', { name: 'Show B' }).click();
  await page.getByRole('button', { name: 'Season 2' }).click();
  await expect(page.getByText('B episode 2x1')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.episode', { hasText: 'A episode 1x1' })).toBeVisible();
});

test('a finished show can be played again', async ({ page, server }) => {
  for (const e of ['s1e1', 's1e2', 's2e1', 's2e2']) server.setUserData('ann', `a-${e}`, { Played: true });
  await page.goto('/item/show-a');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page).toHaveURL(/\/play\/a-s1e1/);
});

test('a page that fails to load leaves the menu usable', async ({ page, server }) => {
  server.options.status = { '/Items/m1': 500 };
  await page.goto('/item/m1');
  await expect(page.getByText(/Something went wrong/)).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.nav')).toBeVisible();
});

test('reloads once when an update removed the files an open page still needs', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.row').first()).toBeVisible();
  let gone = true;
  await page.route(/\/assets\/Library-.*\.js/, (r) => (gone ? r.fulfill({ status: 404 }) : r.continue()));
  await page.route(/\/$|\/library\//, (r) => {
    gone = false; // the reload brings the new version
    return r.continue();
  });
  await page.locator('.nav__links').getByText('Movies', { exact: true }).click();
  await expect(page.getByLabel('Sort')).toBeVisible({ timeout: 15_000 });
  expect(gone).toBe(false);
});

test.describe('signing in', () => {
  test.use({ signedIn: false });

  test('says what went wrong', async ({ page, server }) => {
    await page.goto('/');
    await page.getByLabel('User').fill('ann');
    await page.getByLabel('Password').fill('nope');
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByText('Wrong username or password.')).toBeVisible();
    server.options.status = { AuthenticateByName: 502 };
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByText(/Can't reach the server/)).toBeVisible();
  });

  test('the next person never sees the last one’s rows', async ({ page, server }) => {
    server.setUserData('ann', 'm7', { PlaybackPositionTicks: 5e8, PlayedPercentage: 40 });
    const signIn = async (name: string) => {
      await page.getByLabel('User').fill(name);
      await page.getByLabel('Password').fill('pw');
      await page.getByRole('button', { name: 'Sign In' }).click();
      await expect(page.getByRole('heading', { name: /Recently Added Movies/ })).toBeVisible();
    };
    await page.goto('/');
    await signIn('ann');
    await expect(page.getByRole('heading', { name: 'Continue Watching' })).toBeVisible();
    // the server ends the session, for example after a password change
    server.options.status = { '/Items/lib-movies': 401 };
    await page.locator('.nav__links').getByText('Movies', { exact: true }).click();
    await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible();
    server.options.status = {};
    await page.evaluate(() => history.pushState(null, '', '/'));
    await page.goto('about:blank').catch(() => {});
    await page.goto('/');
    await signIn('ben');
    await expect(page.getByRole('heading', { name: 'Continue Watching' })).toHaveCount(0);
  });
});

test('works when Seerr is down', async ({ page, server }) => {
  server.options.seerr = false;
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Recently Added Movies/ })).toBeVisible();
});

test('a search that led somewhere is offered again, and can be cleared', async ({ page }) => {
  await page.goto('/search?q=spidermans');
  await page.getByRole('link', { name: "Spider-Man's Test" }).click();
  await expect(page.locator('.detail')).toBeVisible();
  await page.goto('/search');
  await page.getByRole('button', { name: 'spidermans' }).click();
  await expect(page.getByRole('link', { name: "Spider-Man's Test" })).toBeVisible();
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(page.getByRole('searchbox')).toHaveValue('');
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(page.getByText('Recent searches')).toHaveCount(0);
});

test('on a phone, the menu on a poster opens along the bottom and Discover is still reachable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/library/lib-movies');
  await page.locator('.card__more').first().click();
  await expect(page.getByRole('menu')).toBeVisible();
  await expect.poll(async () => {
    const b = (await page.getByRole('menu').boundingBox())!;
    return [b.x, b.width, Math.round(b.y + b.height)];
  }).toEqual([0, 390, 844]);
  await page.locator('.im__scrim').click({ position: { x: 20, y: 20 } });
  await page.getByRole('button', { name: 'More', exact: true }).first().click();
  await page.getByRole('menuitem', { name: 'Discover' }).click();
  await expect(page).toHaveURL(/\/discover\/movie/);
});

test('a library can be narrowed to a genre and a first letter, and Back keeps both', async ({ page, server }) => {
  await page.goto('/library/lib-movies');
  await page.getByLabel('Genre').selectOption('Comedy');
  await expect(page.locator('.page__count')).toHaveText('40');
  await page.getByRole('button', { name: 'M', exact: true }).click();
  await expect(page).toHaveURL(/genre=Comedy&letter=M/);
  await expect(page.locator('.page__count')).toHaveText('40');
  await page.locator('.vgrid .card').first().click();
  await expect(page.locator('.detail')).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel('Genre')).toHaveValue('Comedy');
  await page.getByRole('button', { name: 'X', exact: true }).click();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.locator('.page__count')).toHaveText('301');
  expect(server.calls('/Items').some((c) => c.query.get('genres') === 'Comedy' && c.query.get('nameStartsWith') === 'M')).toBe(true);
});

test('a title that was removed says so right away', async ({ page, server }) => {
  await page.goto('/item/gone');
  await expect(page.getByText("This isn't here any more")).toBeVisible({ timeout: 2000 });
  expect(server.calls('/Items/gone')).toHaveLength(1);
});

test('the ? key lists the player shortcuts, and number keys jump', async ({ page }) => {
  await page.goto('/play/m0');
  const at = () => page.evaluate(() => { const v = document.querySelector('video'); return v?.duration ? v.currentTime / v.duration : -1; });
  await expect.poll(at).toBeGreaterThanOrEqual(0);
  await page.keyboard.press('5');
  await expect.poll(at).toBeGreaterThan(0.45);
  await page.keyboard.press('?');
  await expect(page.getByText('Jump to 0% to 90%')).toBeVisible();
});
