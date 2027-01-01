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
  await page.getByRole('button', { name: /Start now/ }).click();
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

test('everyone can choose their own reactions', async ({ page, browser, server }) => {
  const { bob } = await party(page, browser, server);
  await bob.getByRole('button', { name: 'Change the reactions' }).click();
  await bob.getByRole('button', { name: 'Replace 👏' }).click();
  await bob.getByRole('button', { name: 'Use 💀' }).click();
  await bob.getByLabel('Any other emoji').fill('nope');
  await expect(bob.getByRole('button', { name: 'Use', exact: true })).toBeDisabled();
  await bob.getByLabel('Any other emoji').fill('🦥');
  await bob.getByRole('button', { name: 'Use', exact: true }).click();
  await bob.getByRole('button', { name: 'Done' }).click();
  await bob.getByRole('button', { name: 'React 🦥' }).click();
  await expect(page.locator('.pov__floats span', { hasText: '🦥' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'React 💀' })).toHaveCount(0); // ann keeps her own
  // still there after a reload
  await bob.reload();
  await expect(bob.getByRole('button', { name: 'React 💀' })).toBeVisible();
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
  await page.getByRole('button', { name: /Start now/ }).click();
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

test('up next: added from the player, plays for everyone when the video ends', async ({ page, browser, server }) => {
  const { bob, c } = await party(page, browser, server, 'a-s1e1');
  await bob.getByRole('tab', { name: /Up next/ }).click();
  const find = bob.getByPlaceholder('Find something to add');
  await find.pressSequentially('movie 007');
  await bob.locator('.pq__row--add', { hasText: 'Movie 007' }).click();
  await find.fill('show b');
  await bob.locator('.pq__row--add', { hasText: 'Show B' }).click();
  await expect(bob.locator('.pq__row')).toHaveText([/Movie 007/, /Show B · S1:E1/]);
  // ann sees it, and turns the order around
  await page.getByRole('tab', { name: /Up next/ }).click();
  await page.getByRole('button', { name: 'Move Movie 007 down' }).click();
  await expect(bob.locator('.pq__row')).toHaveText([/Show B/, /Movie 007/]);
  await page.getByRole('button', { name: 'Remove Show B · S1:E1' }).click();
  await expect(bob.locator('.pq__row')).toHaveCount(1);
  // the queue goes before the next episode
  const room = server.party(c)!;
  room.command([...room.people.keys()][0], { t: 'seek', pos: 116 });
  await expect(bob).toHaveURL(/play\/m7/, { timeout: 20_000 });
  await expect(page).toHaveURL(/play\/m7/);
  await inStep(page, bob);
  await expect(page.getByText('Nothing yet.')).toBeVisible();
  await bob.context().close();
});

test('adding to the queue from a movie page while the party goes on', async ({ page, server }) => {
  await page.goto('/item/m1');
  await page.getByRole('button', { name: 'Start a watch party' }).click();
  await page.getByRole('button', { name: /Start now/ }).click();
  const c = await code(page);
  await page.goto('/item/m5');
  await page.getByRole('button', { name: 'Add to your watch party' }).click();
  await page.getByRole('button', { name: /Add to Up next/ }).click();
  await expect.poll(() => server.party(c)!.queue.map((e) => e.item)).toEqual(['m5']);
});

test('a planned party: invite, countdown, RSVP, and it starts by itself', async ({ page, browser, server }) => {
  await page.goto('/item/m3');
  await page.getByRole('button', { name: 'Start a watch party' }).click();
  await page.getByRole('button', { name: /Plan it for later/ }).click();
  await page.getByRole('button', { name: 'Tomorrow 8 PM' }).click();
  await page.getByRole('button', { name: /Plan for Tomorrow/ }).click();
  await expect(page.getByText('Your watch party')).toBeVisible();
  const c = await code(page);
  const bob = await friend(browser, server, 'bob');
  await bob.goto(`/party/${c}`);
  await expect(bob.getByText('ann invited you to a watch party')).toBeVisible();
  await bob.getByRole('button', { name: "I'm coming" }).click();
  await expect(bob.getByText('ann and bob are coming')).toBeVisible();
  await expect(page.getByText('ann and bob are coming')).toBeVisible({ timeout: 10_000 });
  const [file] = await Promise.all([bob.waitForEvent('download'), bob.getByRole('button', { name: 'Apple or other calendar' }).click()]);
  expect(file.suggestedFilename()).toBe('watch-party.ics');
  // the day comes: bob gets reminded wherever he is in the app
  const room = server.party(c)!;
  room.reschedule(Date.now() + 14_000);
  await bob.goto('/');
  await expect(bob.locator('.pbar', { hasText: 'Movie 003' })).toBeVisible();
  await bob.locator('.pbar').getByRole('button', { name: 'Join' }).click();
  await bob.getByRole('button', { name: 'Join early' }).click();
  await expect(bob.getByText(/^Starts in 0:/)).toBeVisible();
  await page.getByRole('button', { name: 'Join early' }).click();
  // a guest can't start it before its time
  await bob.locator('video').click();
  await expect(bob.getByText(/Only the host can start it sooner/)).toBeVisible();
  await inStep(page, bob);
  expect(room.info.startsAt).toBeUndefined();
  await bob.context().close();
});

test('the host can move or cancel a planned party', async ({ page, server }) => {
  await page.goto('/item/m3');
  await page.getByRole('button', { name: 'Start a watch party' }).click();
  await page.getByRole('button', { name: /Plan it for later/ }).click();
  await page.getByRole('button', { name: /^Plan for/ }).click();
  const c = await code(page);
  await page.getByRole('button', { name: 'Change the time' }).click();
  await page.getByLabel('Day and time').fill('2027-03-01T19:30');
  await page.getByRole('button', { name: /^Move to/ }).click();
  await expect.poll(() => server.party(c)!.info.startsAt).toBe(new Date('2027-03-01T19:30').getTime());
  await page.getByRole('button', { name: 'Cancel the party' }).click();
  await page.getByRole('button', { name: 'Cancel it' }).click();
  await expect(page.getByPlaceholder('Party code')).toBeVisible();
  expect(server.party(c)).toBeUndefined();
});

const hum = (p: Page) =>
  p.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const c = new AudioContext();
      const [o, g, d] = [c.createOscillator(), c.createGain(), c.createMediaStreamDestination()];
      g.gain.value = 0.3;
      o.connect(g).connect(d);
      o.start();
      return d.stream;
    };
  });
const joinVoice = (p: Page) => p.getByRole('button', { name: /Join voice chat/ }).click();
const hears = (p: Page, who: string) => expect(p.locator('.pv__face--talk', { hasText: who[0].toUpperCase() })).toBeVisible({ timeout: 15_000 });

test('voice chat: people hear each other directly, can mute, and the movie makes room', async ({ page, browser, server }) => {
  const { bob } = await party(page, browser, server);
  // the pretend microphone only clicks, which is too short to turn the movie down for: let bob hum
  await hum(bob);
  await joinVoice(page);
  await expect(bob.getByText('ann is in it')).toBeVisible();
  await joinVoice(bob);
  await hears(page, 'bob');
  await hears(bob, 'ann');
  // straight from one to the other, not through the server
  await page.getByRole('button', { name: /People and settings/ }).click();
  await expect(page.locator('.pp__person', { hasText: 'bob' })).toContainText('in voice chat');
  await expect(page.locator('.pp__person', { hasText: 'bob' })).not.toContainText('through the server', { timeout: 15_000 });
  await hears(page, 'bob');
  const loud = () => page.evaluate(() => document.querySelector('video')!.volume);
  await expect.poll(loud).toBeLessThan(0.6);
  await page.locator('video').focus().catch(() => {});
  await bob.getByRole('button', { name: 'Mute microphone' }).click();
  await expect(page.locator('.pp__person', { hasText: 'bob' })).toContainText('muted');
  await expect(page.locator('.pv__face--talk', { hasText: 'B' })).toHaveCount(0);
  await expect.poll(loud).toBe(1);
  await bob.keyboard.press('v');
  await hears(page, 'bob');
  // closing the player doesn't hang up
  await page.goBack();
  await expect(page.locator('.pbar').getByRole('button', { name: 'Mute microphone' })).toBeVisible();
  await bob.getByRole('button', { name: 'Leave voice chat' }).click();
  await expect(bob.getByText('ann is in it')).toBeVisible();
  await bob.context().close();
});

test('cameras: people see each other, float over the movie, and open in a window', async ({ page, browser, server }) => {
  // the system's floating window doesn't exist in a test browser, an ordinary one does
  const plain = () => {
    delete (window as unknown as { documentPictureInPicture?: unknown }).documentPictureInPicture;
    Object.defineProperty(document, 'pictureInPictureEnabled', { value: false });
  };
  await page.addInitScript(plain);
  const { bob } = await party(page, browser, server);
  const sees = (p: Page, sel: string) => expect.poll(() => p.evaluate((s) => document.querySelector<HTMLVideoElement>(s)?.videoWidth ?? 0, sel), { timeout: 15_000 }).toBeGreaterThan(0);
  await joinVoice(page);
  await bob.getByRole('button', { name: 'Join with camera' }).click();
  await sees(page, 'video[aria-label="Camera of bob"]');
  // ann turns hers on later, over the same connection
  await page.getByRole('button', { name: 'Turn camera on' }).click();
  await sees(bob, 'video[aria-label="Camera of ann"]');
  await sees(page, 'video[aria-label="Camera of ann"]');
  // the movie and the people each have their own volume
  await page.getByLabel('Movie volume').fill('0.3');
  await page.getByLabel('People volume').fill('1.5');
  await page.getByRole('button', { name: 'Mute microphone' }).click();
  await bob.getByRole('button', { name: 'Mute microphone' }).click();
  await expect.poll(() => page.evaluate(() => document.querySelector<HTMLVideoElement>('.player__video')!.volume)).toBeCloseTo(0.3);
  // over the movie, dragged to the left
  await page.locator('.pcam', { hasText: 'bob' }).hover();
  await page.getByRole('button', { name: 'Put bob over the movie' }).click();
  const float = page.locator('.pcam--float');
  await expect(float).toBeVisible();
  const from = (await float.boundingBox())!;
  await page.mouse.move(from.x + 50, from.y + 60);
  await page.mouse.down();
  await page.mouse.move(from.x - 350, from.y + 100, { steps: 5 });
  await page.mouse.up();
  expect((await float.boundingBox())!.x).toBeCloseTo(from.x - 400, -1);
  expect((await video(page)).paused).toBe(false); // a drag is no click on the movie
  // into a window, and back by closing it
  await float.hover();
  const opened = page.waitForEvent('popup');
  await float.getByRole('button', { name: 'Open bob in a window' }).click();
  const win = await opened;
  await sees(win, 'video');
  await expect(float).toHaveCount(0);
  await win.close();
  await expect(float).toBeVisible();
  // bob turns his camera off
  await bob.getByRole('button', { name: 'Turn camera off' }).click();
  await expect(page.locator('.pcam', { hasText: 'bob' })).toHaveCount(0);
  await sees(bob, 'video[aria-label="Camera of ann"]');
  await bob.context().close();
});

/** Puts a bad network between a page and the party: `stall` holds everything back, `rate` lets this many bytes a second through. */
async function badLine(page: Page) {
  let broken = 0;
  const line = { stall: false, rate: Infinity, opened: 0, hang: () => void (broken = line.opened) };
  await page.routeWebSocket(/watch-party\/socket/, (ws) => {
    const nth = ++line.opened;
    const server = ws.connectToServer();
    const pipe = (to: { send(m: string | Buffer): void }) => {
      const queue: (string | Buffer)[] = [];
      let room = 0;
      const t = setInterval(() => {
        room = Math.min(room + line.rate / 20, Math.max(2000, line.rate / 20));
        while (!line.stall && nth > broken && queue.length && room > 0) {
          room -= queue[0].length;
          try {
            to.send(queue.shift()!);
          } catch {
            return clearInterval(t); // closed
          }
        }
      }, 50);
      return (m: string | Buffer) => void queue.push(m);
    };
    ws.onMessage(pipe(server));
    server.onMessage(pipe(ws));
  });
  return line;
}

test('a network that hangs for a while: nobody notices, and nobody has to reconnect', async ({ page, browser, server }) => {
  const line = await badLine(page);
  const { bob } = await party(page, browser, server);
  await page.evaluate(() => {
    const w = window as unknown as { lost: number };
    w.lost = 0;
    new MutationObserver(() => document.body.innerText.includes('Reconnecting') && w.lost++).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  line.stall = true;
  await page.waitForTimeout(11_000);
  line.stall = false;
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => (window as unknown as { lost: number }).lost)).toBe(0);
  // and the party still works, both ways
  await page.keyboard.press('k');
  await expect.poll(async () => (await video(bob)).paused).toBe(true);
  await bob.keyboard.press('k');
  await expect.poll(async () => (await video(page)).paused).toBe(false);
  await inStep(page, bob);
  await bob.context().close();
});

test('one connection that hangs is replaced by a new one within seconds, unnoticed', async ({ page, browser, server }) => {
  const line = await badLine(page);
  const { bob } = await party(page, browser, server);
  line.hang(); // what is open now never gets anything through again
  await expect.poll(() => line.opened, { timeout: 12_000 }).toBe(2);
  await expect(page.getByText('Reconnecting to the party')).toBeHidden();
  await page.keyboard.press('k');
  await expect.poll(async () => (await video(bob)).paused).toBe(true);
  await expect(page.getByText('opened in another tab')).toBeHidden();
  await bob.context().close();
});

test('sound through the server on a slow network does not hold up the party', async ({ page, browser, server }) => {
  const strict = () => {
    const R = RTCPeerConnection;
    window.RTCPeerConnection = class extends R {
      constructor(c: RTCConfiguration) {
        super({ ...c, iceServers: [], iceTransportPolicy: 'relay' });
      }
    } as typeof R;
  };
  await page.addInitScript(strict);
  const line = await badLine(page);
  const { bob } = await party(page, browser, server);
  await hum(bob);
  await joinVoice(page);
  await joinVoice(bob);
  await hears(page, 'bob');
  line.rate = 4000; // the sound alone is twice that
  await page.waitForTimeout(14_000);
  const t = Date.now();
  await bob.keyboard.press('k');
  await expect.poll(async () => (await video(page)).paused, { timeout: 20_000, intervals: [100] }).toBe(true);
  expect(Date.now() - t).toBeLessThan(8000);
  await bob.context().close();
});

test('voice chat goes through the server when a direct connection is impossible', async ({ page, browser, server }) => {
  // like two strict networks: connections are tried, but never stand
  const strict = () => {
    const R = RTCPeerConnection;
    window.RTCPeerConnection = class extends R {
      constructor(c: RTCConfiguration) {
        super({ ...c, iceServers: [], iceTransportPolicy: 'relay' });
      }
    } as typeof R;
  };
  await page.addInitScript(strict);
  const { bob } = await party(page, browser, server);
  await joinVoice(page);
  await joinVoice(bob);
  await hears(page, 'bob');
  await hears(bob, 'ann');
  await page.getByRole('button', { name: /People and settings/ }).click();
  await expect(page.locator('.pp__person', { hasText: 'bob' })).toContainText('through the server');
  // the party's connection drops and comes back: so does the sound
  server.cutParty(true);
  await expect(page.getByText('Reconnecting to the party')).toBeVisible();
  await expect(page.locator('.pv__face--talk', { hasText: 'B' })).toHaveCount(0, { timeout: 5000 });
  server.cutParty(false);
  await hears(page, 'bob');
  await hears(bob, 'ann');
  // push to talk: silent until the button is held
  await bob.getByRole('button', { name: 'Voice settings' }).click();
  await bob.getByLabel('Push to talk').check();
  await expect(page.locator('.pv__face--talk', { hasText: 'B' })).toHaveCount(0, { timeout: 5000 });
  await bob.keyboard.down('v');
  await hears(page, 'bob');
  await bob.keyboard.up('v');
  await expect(page.locator('.pv__face--talk', { hasText: 'B' })).toHaveCount(0, { timeout: 5000 });
  await bob.context().close();
});

test('a party without a movie: people gather, suggest, and the pick opens for everyone', async ({ page, browser, server }) => {
  await page.goto('/party');
  await page.getByRole('button', { name: 'Start a party' }).click();
  await expect(page.getByRole('heading', { name: 'What are we watching?' })).toBeVisible();
  const c = await code(page);
  const bob = await friend(browser, server, 'bob', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await bob.goto(`/party/${c}`);
  await expect(bob.getByText('ann invited you to a watch party')).toBeVisible();
  await bob.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(bob.getByRole('heading', { name: 'What are we watching?' })).toBeVisible();
  const cat = await friend(browser, server, 'cat');
  await cat.goto(`/party/${c}`);
  await cat.getByRole('button', { name: 'Chat only' }).click();
  const tv = await friend(browser, server, 'dan', { viewport: { width: 1920, height: 1080 } });
  await tv.goto('/tv/party');
  await expect(tv.locator('.pkb')).toBeVisible();
  await tv.keyboard.type(c);
  await expect(tv.getByText(/Nothing is picked yet/)).toBeVisible();
  // bob suggests from inside the party, ann starts it
  await bob.getByPlaceholder('Find something to add').fill('movie 007');
  await bob.locator('.pq__row--add').first().click();
  await page.getByRole('button', { name: 'Watch Movie 007' }).click();
  for (const p of [page, bob, tv]) await expect(p).toHaveURL(/play\/m7/);
  await expect(page.getByText('Everyone is ready. Press play to start')).toBeVisible({ timeout: 15_000 });
  expect((await video(bob)).paused).toBe(true);
  await page.keyboard.press('k');
  await inStep(page, bob);
  await inStep(page, tv);
  // who only came to chat stays with the chat
  await expect(cat).toHaveURL(/party/);
  await expect(cat.getByText('Movie 007').first()).toBeVisible();
  for (const p of [bob, cat, tv]) await p.context().close();
});

test('with cameras on, the chat stays readable and the message box in reach, in any window', async ({ page, browser, server }) => {
  await page.goto('/party');
  await page.getByRole('button', { name: 'Start a party' }).click();
  const c = await code(page);
  const bob = await friend(browser, server, 'bob');
  await bob.goto(`/party/${c}`);
  await bob.getByRole('button', { name: 'Join', exact: true }).click();
  for (const p of [page, bob]) await p.getByRole('button', { name: 'Join with camera' }).click();
  await expect(page.locator('.pcam')).toHaveCount(2);
  await page.getByRole('tab', { name: 'Chat' }).click();
  const check = async (w: number, h: number) => {
    await page.setViewportSize({ width: w, height: h });
    await page.getByRole('tab', { name: 'Chat' }).hover();
    await page.mouse.wheel(0, 3000);
    await page.mouse.wheel(0, 3000);
    await expect(page.getByLabel('Message', { exact: true })).toBeInViewport({ ratio: 1 });
    const log = page.locator('.pp__log');
    expect((await log.boundingBox())!.height).toBeGreaterThanOrEqual(119);
    await expect.poll(() => page.evaluate(() => {
      const [l, f] = ['.pp__log', '.pp__foot'].map((s) => document.querySelector(s)!.getBoundingClientRect());
      return l.bottom - f.top;
    })).toBeLessThan(2);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${page.url().includes('play') ? 'play' : 'lobby'}-${w}x${h}.png` });
  };
  const sizes = [[1440, 900], [1280, 650], [1100, 520], [390, 844]];
  for (const [w, h] of sizes) await check(w, h);
  // the same next to a movie
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.evaluate(() => {
    history.pushState({}, '', '/item/m5');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await page.getByRole('button', { name: 'Add to your watch party' }).click();
  await page.getByRole('button', { name: /Watch this together/ }).click();
  await expect(page).toHaveURL(/play\/m5/);
  await page.getByRole('tab', { name: 'Chat' }).click();
  await expect(page.locator('.pp .pcam')).toHaveCount(2);
  for (const [w, h] of sizes) await check(w, h);
  await bob.context().close();
});

test('picking the first movie while browsing, and joining it from another page', async ({ page, browser, server }) => {
  await page.goto('/party');
  await page.getByRole('button', { name: 'Start a party' }).click();
  const c = await code(page);
  const bob = await friend(browser, server, 'bob');
  await bob.goto(`/party/${c}`);
  await bob.getByRole('button', { name: 'Join', exact: true }).click();
  await bob.getByRole('button', { name: 'Browse' }).click();
  await expect(bob.locator('.pbar')).toContainText('2 people, nothing picked yet');
  await page.goto('/item/m5'); // also a reload: the seat is kept
  await page.getByRole('button', { name: 'Add to your watch party' }).click();
  await page.getByRole('button', { name: /Watch this together/ }).click();
  await expect(page).toHaveURL(/play\/m5/);
  await bob.getByRole('button', { name: 'Back to it' }).click();
  await expect(bob).toHaveURL(/play\/m5/);
  await expect(page.getByText('Everyone is ready. Press play to start')).toBeVisible();
  await page.keyboard.press('k');
  await inStep(page, bob);
  await bob.context().close();
});

test('a planned party can leave the choice open', async ({ page, server }) => {
  await page.goto('/party');
  await page.getByRole('button', { name: 'Plan one for later' }).click();
  await page.getByRole('button', { name: /^Plan for/ }).click();
  await expect(page.getByRole('timer')).toBeVisible();
  const c = await code(page);
  expect(server.party(c)!.state.item).toBe('');
  await page.getByRole('button', { name: 'Join early' }).click();
  await expect(page.getByText(/^Planned for/)).toBeVisible();
});
