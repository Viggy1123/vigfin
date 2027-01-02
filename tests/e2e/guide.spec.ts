import { expect, test } from './fixtures';

// Guide art is often a tall movie poster in a wide frame: all of it must show, never a zoomed-in slice.

const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
const svg = (w: number, h: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#1d4ed8"/><rect x="10" y="10" width="${w - 20}" height="${h - 20}" fill="none" stroke="#f97316" stroke-width="20"/><circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) / 4}" fill="#fde68a"/></svg>`;

test.beforeEach(async ({ page, server }) => {
  const prog = (Id: string, Name: string, from: number, to: number) => ({ Id, ChannelId: 'c1', Name, IsMovie: true, ProductionYear: 2012, OfficialRating: 'PG-13', Overview: 'When mankind beams a radio signal into space, a reply comes back.', StartDate: at(from), EndDate: at(to), ImageTags: { Primary: 't' } });
  server.options.live = { channels: [{ Id: 'c1', Name: 'Sci-Fi', ChannelNumber: '9' }], programs: [prog('poster', 'Tall Poster', -20, 60), prog('wide', 'Wide Still', 60, 120)] };
  await page.route(/\/Items\/(poster|wide)\/Images\/Primary/, (r) => r.fulfill({ contentType: 'image/svg+xml', body: r.request().url().includes('/poster/') ? svg(400, 600) : svg(640, 360) }));
});

for (const [name, path, art, w, h] of [
  ['web', '/guide', '.guide__art', 1280, 800],
  ['phone', '/guide', '.guide__art', 390, 844],
  ['TV', '/tv/guide', '.guide__pic', 1280, 720],
] as const)
  test(`The guide shows whole pictures (${name})`, async ({ page }, info) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(path);
    const pic = page.locator(`${art} .fit__art`);
    for (const show of ['Tall Poster', 'Wide Still']) {
      const cell = page.getByRole('button', { name: show }).first();
      await cell.focus();
      if (name !== 'TV' && show === 'Wide Still') await cell.press('Enter'); // the show on now is already picked
      await expect(page.locator('h1')).toHaveText(show);
      await expect(pic).toHaveCSS('opacity', '1');
      await expect(pic).toHaveCSS('object-fit', 'contain');
      await expect(page.locator(`${art} .fit__bg`)).toHaveCSS('object-fit', 'cover');
      const [frame, img] = [await page.locator(art).boundingBox(), await pic.boundingBox()];
      expect(Math.abs(img!.height - frame!.height)).toBeLessThan(2);
      await page.screenshot({ path: info.outputPath(`${show}.png`) });
    }
  });
