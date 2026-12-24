import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setCurrentSession } from '../../src/api/jellyfin';
import { deviceProfile, getPlayback, markUnplayable, reportStopped, stopEncoding } from '../../src/api/playback';

const bodies: any[] = [];
let source: Record<string, unknown>;
const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
  bodies.push(init.body ? JSON.parse(String(init.body)) : undefined);
  return new Response(JSON.stringify({ PlaySessionId: 'p1', MediaSources: [source] }));
});

beforeEach(() => {
  bodies.length = 0;
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('');
  setCurrentSession({ token: 'secret', userId: 'u', userName: 'u' });
  source = { Id: 'file1', SupportsDirectPlay: true };
});

describe('getPlayback', () => {
  it('names the file whenever a track is chosen, because Jellyfin ignores the choice otherwise', async () => {
    await getPlayback('a', { audioIndex: 2 });
    expect(bodies[0]).toMatchObject({ MediaSourceId: 'a', AudioStreamIndex: 2 });
    // from then on, the version that is really playing
    await getPlayback('a', { audioIndex: 1 });
    expect(bodies[1].MediaSourceId).toBe('file1');
  });
  it('leaves the file and tracks to the server on a plain start', async () => {
    await getPlayback('b');
    expect(bodies[0].MediaSourceId).toBeUndefined();
  });
  it('asks for a full conversion once a file has failed to play', async () => {
    expect(markUnplayable('c')).toBe(true);
    expect(markUnplayable('c')).toBe(false);
    await getPlayback('c');
    expect(bodies[0]).toMatchObject({ EnableDirectPlay: false, AllowVideoStreamCopy: false, EnableTranscoding: true });
  });
  it('plays the file itself when it can, and the server stream when it cannot', async () => {
    expect(await getPlayback('d')).toMatchObject({ playMethod: 'DirectPlay', isHls: false });
    source = { Id: 'file1', TranscodingUrl: '/videos/x/master.m3u8?TranscodeReasons=ContainerNotSupported' };
    expect(await getPlayback('d')).toMatchObject({ playMethod: 'Transcode', isHls: true, url: '/jf/videos/x/master.m3u8?TranscodeReasons=ContainerNotSupported' });
  });
});

it('only offers the first audio track, and no 10-bit H.264 unless the browser has it, for playing a file as-is', () => {
  const props = () => deviceProfile().CodecProfiles.map((p) => p.Conditions[0].Property);
  expect(props()).toEqual(['IsSecondaryAudio', 'VideoProfile']);
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('probably');
  expect(props()).toEqual(['IsSecondaryAudio']);
});

describe('leaving', () => {
  it('identifies the device in the last reports', async () => {
    await reportStopped({ ItemId: 'a', MediaSourceId: 'a', PlaySessionId: 'p', PositionTicks: 5 });
    const init = fetchMock.mock.calls[0][1];
    expect(init.keepalive).toBe(true);
    expect((init.headers as Record<string, string>).Authorization).toMatch(/DeviceId=".+".*Token="secret"/);
  });
  it('does nothing after signing out, instead of throwing', async () => {
    setCurrentSession(null);
    await reportStopped({ ItemId: 'a', MediaSourceId: 'a', PlaySessionId: 'p', PositionTicks: 5 });
    await stopEncoding('p');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
