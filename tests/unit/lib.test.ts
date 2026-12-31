import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { episodeLabel, qs, runtime, yearRange, type Item } from '../../src/api/jellyfin';
import { channelLogo, programSub, type Channel, type Program } from '../../src/api/livetv';
import type { SeerrDetails } from '../../src/api/seerr';
import { seasonStates } from '../../src/components/SeasonPicker';
import { autoCap, capForNetwork, ORIGINAL, rememberCap, shortLabel, stepBelow } from '../../src/lib/autoQuality';
import { recoverHls } from '../../src/lib/hlsErrors';
import { inSeason, HOLIDAYS, nextHoliday } from '../../src/lib/holidays';
import { closeMatches } from '../../src/lib/search';
import { languageName, trackLabel } from '../../src/lib/tracks';

const item = (o: Partial<Item>) => ({ Id: 'x', Name: 'x', Type: 'Movie', ...o }) as Item;

describe('search', () => {
  const names = ["Schindler's List", 'Spider-Man', 'Fast & Furious', 'WALL·E', 'Amélie', 'The Man', 'Mission: Impossible', '千と千尋の神隠し'];
  const find = (q: string) => closeMatches(names.map((Name) => item({ Name })), q).map((i) => i.Name);
  it.each([
    ['schindlers', "Schindler's List"],
    ['schindler’s list', "Schindler's List"],
    ['spiderman', 'Spider-Man'],
    ['spider man', 'Spider-Man'],
    ['fast and fur', 'Fast & Furious'],
    ['walle', 'WALL·E'],
    ['amelie', 'Amélie'],
    ['impossible', 'Mission: Impossible'],
    ['千と', '千と千尋の神隠し'],
  ])('%s finds %s', (q, name) => expect(find(q)).toEqual([name]));
  it('leaves out loose matches', () => expect(find('the list')).toEqual([]));
  it('also looks at the original title', () => expect(closeMatches([item({ Name: 'Spirited Away', OriginalTitle: 'Sen to Chihiro' })], 'chihiro')).toHaveLength(1));
});

describe('auto quality', () => {
  beforeEach(() => localStorage.clear());
  it('starts at Original unless a slow connection was measured lately', () => {
    expect(autoCap()).toBe(ORIGINAL);
    rememberCap(4_000_000);
    expect(autoCap()).toBe(4_000_000);
    vi.useFakeTimers({ now: Date.now() + 31 * 60_000 });
    expect(autoCap()).toBe(ORIGINAL);
    vi.useRealTimers();
  });
  it('fits the measured connection with room to spare', () => {
    expect(capForNetwork(30_000_000)).toBe(20_000_000);
    expect(capForNetwork(1_000_000)).toBe(500_000);
    expect(capForNetwork(1000)).toBe(250_000);
  });
  it('steps down one at a time, but not below 4 Mbps without a measurement', () => {
    expect(stepBelow(20_000_000)).toBe(15_000_000);
    expect(stepBelow(4_000_000)).toBeUndefined();
  });
  it('names bitrates', () => expect([ORIGINAL, 1_500_000, 720_000].map(shortLabel)).toEqual(['Original', '1.5 Mbps', '720 kbps']));
});

describe('holidays', () => {
  it('counts the day itself, then moves on, across New Year', () => {
    expect(nextHoliday(new Date(2026, 11, 25)).key).toBe('christmas');
    expect(nextHoliday(new Date(2026, 11, 26)).key).toBe('valentines');
    expect(nextHoliday(new Date(2027, 9, 31)).key).toBe('halloween');
  });
  it('knows the season', () => {
    const h = HOLIDAYS.find((x) => x.key === 'halloween')!;
    expect([new Date(2026, 9, 1), new Date(2026, 10, 1)].map((d) => inSeason(h, d))).toEqual([true, false]);
  });
});

describe('labels', () => {
  it('formats running time, years and episodes', () => {
    expect([runtime(undefined), runtime(45 * 6e8), runtime(125 * 6e8)]).toEqual(['', '45m', '2h 5m']);
    expect(yearRange(item({ Type: 'Series', ProductionYear: 2010, Status: 'Continuing' }))).toBe('2010 - Present');
    expect(yearRange(item({ Type: 'Series', ProductionYear: 2010, Status: 'Ended', EndDate: '2014-06-01' }))).toBe('2010 - 2014');
    expect(episodeLabel(item({ Type: 'Episode', ParentIndexNumber: 0, IndexNumber: 3 }))).toBe('S0:E3');
  });
  it('drops empty query values', () => expect(qs({ a: 0, b: '', c: undefined, d: ['1', '2'], e: false })).toBe('?a=0&d=1%2C2&e=false'));
  it('uses our own channel logos by name', () => {
    expect(channelLogo({ Id: '1', Name: ' Sci-Fi  TV' } as Channel)).toBe('/channel-logos/sci-fi-tv.png');
    expect(channelLogo({ Id: '1', Name: 'KQED' } as Channel)).toBeUndefined();
    expect(programSub({ ParentIndexNumber: 2, IndexNumber: 5, EpisodeTitle: 'Pilot' } as Program)).toBe('S2 E5 · Pilot');
  });
});

it('a season counts as requested unless the request was declined or failed', () => {
  const d = { mediaInfo: { seasons: [{ seasonNumber: 1, status: 5 }], requests: [{ status: 1, seasons: [{ seasonNumber: 2 }] }, { status: 3, seasons: [{ seasonNumber: 3 }] }] } };
  expect([...seasonStates(d as unknown as SeerrDetails)]).toEqual([[1, 'available'], [2, 'requested']]);
});

describe('stream recovery', () => {
  const Ctor = { Events: { ERROR: 'e', FRAG_BUFFERED: 'b', DESTROYING: 'd', MEDIA_ATTACHING: 'a' }, ErrorTypes: { NETWORK_ERROR: 'net', MEDIA_ERROR: 'media' } };
  const setup = () => {
    const on: Record<string, (...a: unknown[]) => void> = {};
    const h = { on: (e: string, f: (...a: unknown[]) => void) => (on[e] = f), startLoad: vi.fn(), loadSource: vi.fn(), recoverMediaError: vi.fn() };
    const restart = h.recoverMediaError; // recoverHls puts its own in front
    const fail = vi.fn();
    recoverHls(h as never, Ctor as never, 'url', fail);
    const error = (type: string, details = 'fragLoadError', fatal = true) => {
      on.e('e', { type, details, fatal });
      vi.advanceTimersByTime(1500);
    };
    return { h, on, fail, error, restart };
  };
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
  afterEach(() => void vi.useRealTimers());

  it('retries a dropped connection, but not forever', () => {
    const { h, fail, error } = setup();
    for (let i = 0; i < 6; i++) error('net');
    expect(h.startLoad).toHaveBeenCalledTimes(6);
    expect(fail).not.toHaveBeenCalled();
    error('net');
    expect(fail).toHaveBeenCalledWith(false);
  });
  it('asks for the playlist again when that is what failed', () => {
    const { h, error } = setup();
    error('net', 'manifestLoadError');
    expect(h.loadSource).toHaveBeenCalledWith('url');
  });
  it('starts counting afresh once video arrives', () => {
    const { on, fail, error } = setup();
    for (let i = 0; i < 6; i++) error('net');
    on.b();
    for (let i = 0; i < 6; i++) error('net');
    expect(fail).not.toHaveBeenCalled();
  });
  it('starts the video again after a glitch, unless the person had paused it', () => {
    const { on, error } = setup();
    const v = Object.assign(new EventTarget(), { currentTime: 40, error: null as { code: number } | null, play: vi.fn(async () => {}) });
    on.a('a', { media: v });
    v.dispatchEvent(new Event('playing'));
    // the browser pauses by itself when it can't decode something
    v.error = { code: 3 };
    v.dispatchEvent(new Event('pause'));
    error('media');
    expect(v.play).toHaveBeenCalledTimes(1);
    v.error = null;
    v.dispatchEvent(new Event('pause'));
    error('media');
    expect(v.play).toHaveBeenCalledTimes(1);
  });
  it('gives up on a stream that keeps breaking the decoder, but forgives one glitch an hour', () => {
    const { on, fail, error, restart } = setup();
    on.b();
    for (let i = 0; i < 5; i++) {
      error('media');
      vi.advanceTimersByTime(3_600_000);
    }
    expect(restart).toHaveBeenCalledTimes(5);
    for (let i = 0; i < 3; i++) error('media');
    expect(fail).toHaveBeenCalledWith(true);
  });
  it('ignores errors hls.js handles itself', () => {
    const { h, fail, error } = setup();
    error('net', 'x', false);
    expect(h.startLoad.mock.calls.length + fail.mock.calls.length).toBe(0);
  });
});

describe('track names', () => {
  const sub = (Index: number, DisplayTitle: string, more = {}) => ({ Index, Type: 'Subtitle', Language: 'eng', DisplayTitle, ...more });
  it('drops file details that mean nothing to a viewer', () => {
    expect(trackLabel(sub(2, 'English - Default - SUBRIP - External'))).toBe('English');
    expect(trackLabel(sub(3, 'English - SDH - SUBRIP'))).toBe('English - SDH');
  });
  it('keeps them when two tracks would read the same', () => {
    const all = [sub(2, 'English - SUBRIP'), sub(3, 'English - ASS')];
    expect(all.map((s) => trackLabel(s, all))).toEqual(['English - SUBRIP', 'English - ASS']);
  });
  it('says when a track only has the foreign parts', () => {
    expect(trackLabel(sub(4, 'English - Forced - SUBRIP', { IsForced: true }))).toBe('English (foreign parts only)');
  });
  it('spells out language codes', () => {
    expect(['eng', 'fre', 'ger', 'und', undefined].map(languageName)).toEqual(['English', 'French', 'German', '', '']);
  });
});
