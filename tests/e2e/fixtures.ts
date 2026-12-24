import { test as base, expect } from '@playwright/test';
import { startServer, type TestServer } from './server';

export { expect };

/** Every test gets a signed-in page, an emptied stand-in server, and fails when the app throws. */
export const test = base.extend<{ server: TestServer; signedIn: boolean }, { shared: TestServer }>({
  shared: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const s = await startServer();
      await use(s);
      await s.close();
    },
    { scope: 'worker' },
  ],
  server: async ({ shared }, use) => {
    shared.reset();
    await use(shared);
  },
  signedIn: [true, { option: true }],
  baseURL: async ({ shared }, use) => use(shared.url),
  page: async ({ page, server, signedIn }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route(/image\.tmdb\.org/, (r) => r.abort());
    if (signedIn)
      await page.addInitScript(() => {
        if (location.protocol === 'about:' || sessionStorage.getItem('seeded')) return;
        sessionStorage.setItem('seeded', '1');
        localStorage.setItem('vigfin.session', JSON.stringify({ token: 'token-ann', userId: 'ann', userName: 'ann' }));
      });
    void server;
    await use(page);
    expect(errors).toEqual([]);
  },
});
