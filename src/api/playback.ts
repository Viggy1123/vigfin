import { authHeader, deviceId, JF, jf, maybeSession, partingRequest, qs, session, type MediaSource } from './jellyfin';

// Build a device profile from what this browser can actually decode, so Jellyfin direct plays
// whenever possible (zero server CPU, instant seeking) and only transcodes when it must.
function canPlay(mime: string) {
  const v = document.createElement('video');
  if (v.canPlayType(mime)) return true;
  const MS = (window as unknown as { MediaSource?: { isTypeSupported(t: string): boolean } }).MediaSource;
  return !!MS?.isTypeSupported(mime);
}

/** Limits on what may be played as-is, on top of the codec lists. */
function codecProfiles(tenBitH264: boolean) {
  return [
    // A file played as-is always uses its first audio track, so any other one has to come through a remux.
    { Type: 'VideoAudio', Conditions: [{ Condition: 'Equals', Property: 'IsSecondaryAudio', Value: 'false', IsRequired: false }] },
    // 10-bit H.264 (common for anime) says "h264" like any other file, but Safari and Firefox can't decode it
    ...(tenBitH264
      ? []
      : [{ Type: 'Video', Codec: 'h264', Conditions: [{ Condition: 'EqualsAny', Property: 'VideoProfile', Value: 'high|main|baseline|constrained baseline', IsRequired: false }] }]),
  ];
}

export function deviceProfile() {
  const hevc = canPlay('video/mp4; codecs="hvc1.1.6.L120.90"') || canPlay('video/mp4; codecs="hev1.1.6.L120.90"');
  const av1 = canPlay('video/mp4; codecs="av01.0.08M.08"');
  const vp9 = canPlay('video/webm; codecs="vp9"');
  const ac3 = canPlay('audio/mp4; codecs="ac-3"');
  const eac3 = canPlay('audio/mp4; codecs="ec-3"');
  const mp4Video = ['h264', hevc && 'hevc', av1 && 'av1', vp9 && 'vp9'].filter(Boolean).join(',');
  const mp4Audio = ['aac', 'mp3', 'flac', 'opus', ac3 && 'ac3', eac3 && 'eac3'].filter(Boolean).join(',');
  // Firefox (on Macs since 154, Mozilla bug 2065822) drops pieces of streamed HEVC: everything downloads, nothing plays.
  // Whole HEVC files are fine there; streams come as H.264.
  const hlsVideo = ['h264', hevc && !/Firefox\//.test(navigator.userAgent) && 'hevc'].filter(Boolean).join(',');
  return {
    MaxStreamingBitrate: 120_000_000,
    MaxStaticBitrate: 120_000_000,
    MusicStreamingTranscodingBitrate: 384_000,
    DirectPlayProfiles: [
      { Container: 'mp4,m4v,mov', Type: 'Video', VideoCodec: mp4Video, AudioCodec: mp4Audio },
      ...(vp9 || av1 ? [{ Container: 'webm', Type: 'Video', VideoCodec: ['vp8', vp9 && 'vp9', av1 && 'av1'].filter(Boolean).join(','), AudioCodec: 'vorbis,opus' }] : []),
      { Container: 'mp3,aac,flac,m4a,opus,webm', Type: 'Audio' },
    ],
    TranscodingProfiles: [
      {
        Container: 'mp4',
        Type: 'Video',
        Protocol: 'hls',
        Context: 'Streaming',
        VideoCodec: hlsVideo,
        AudioCodec: ['aac', ac3 && 'ac3', eac3 && 'eac3'].filter(Boolean).join(','),
        MaxAudioChannels: '6',
        MinSegments: 1,
        BreakOnNonKeyFrames: true,
      },
      { Container: 'mp3', Type: 'Audio', Protocol: 'http', Context: 'Streaming', AudioCodec: 'mp3', MaxAudioChannels: '2' },
    ],
    ContainerProfiles: [],
    CodecProfiles: codecProfiles(canPlay('video/mp4; codecs="avc1.6e0033"')),
    SubtitleProfiles: [
      { Format: 'vtt', Method: 'External' },
      { Format: 'srt', Method: 'External' },
      { Format: 'subrip', Method: 'External' },
      // ASS/SSA are text: the server converts them to WebVTT above instead of burning them in,
      // which would force a full re-encode. Only picture subtitles still need burning.
      { Format: 'pgssub', Method: 'Encode' },
      { Format: 'dvdsub', Method: 'Encode' },
    ],
  };
}

/**
 * Profile for AirPlay to an Apple TV. The Apple TV fetches the stream itself, so give it what tvOS plays
 * natively: MP4 direct play, otherwise HLS (fMP4) with video copied when possible, HEVC, Dolby audio,
 * and text subtitles inside the HLS manifest (external <track> elements do not travel over AirPlay).
 */
export function airplayProfile() {
  return {
    MaxStreamingBitrate: 120_000_000,
    MaxStaticBitrate: 120_000_000,
    DirectPlayProfiles: [{ Container: 'mp4,m4v,mov', Type: 'Video', VideoCodec: 'h264,hevc', AudioCodec: 'aac,ac3,eac3,mp3,alac,flac' }],
    TranscodingProfiles: [
      {
        Container: 'mp4',
        Type: 'Video',
        Protocol: 'hls',
        Context: 'Streaming',
        VideoCodec: 'hevc,h264',
        AudioCodec: 'eac3,ac3,aac',
        MaxAudioChannels: '6',
        MinSegments: 1,
        BreakOnNonKeyFrames: true,
        EnableSubtitlesInManifest: true,
      },
    ],
    ContainerProfiles: [],
    CodecProfiles: codecProfiles(false),
    SubtitleProfiles: [
      { Format: 'vtt', Method: 'Hls' },
      { Format: 'srt', Method: 'Hls' },
      { Format: 'subrip', Method: 'Hls' },
      { Format: 'ass', Method: 'Encode' },
      { Format: 'ssa', Method: 'Encode' },
      { Format: 'pgssub', Method: 'Encode' },
      { Format: 'dvdsub', Method: 'Encode' },
    ],
  };
}

export interface PlaybackPlan {
  url: string;
  isHls: boolean;
  playMethod: 'DirectPlay' | 'DirectStream' | 'Transcode';
  playSessionId: string;
  source: MediaSource;
  /** When transcoding, the server starts the stream at StartTimeTicks, so the video clock starts at 0. */
  offsetSeconds: number;
}

/** Items whose file failed to play as-is here, although it should have. They are re-encoded until the page is reloaded. */
const unplayable = new Set<string>();
/** Returns false when the item was already on the list, so there is nothing left to try. */
export function markUnplayable(itemId: string) {
  if (unplayable.has(itemId)) return false;
  unplayable.add(itemId);
  return true;
}
/** Item -> the version (file) it last played from. */
const lastSource = new Map<string, string>();

export async function getPlayback(
  itemId: string,
  opts: { startTicks?: number; audioIndex?: number; subtitleIndex?: number; mediaSourceId?: string; maxBitrate?: number; airplay?: boolean; base?: string } = {},
): Promise<PlaybackPlan> {
  const s = session();
  const picked = opts.audioIndex !== undefined || opts.subtitleIndex !== undefined;
  const reencode = unplayable.has(itemId);
  const info = await jf<{ MediaSources: MediaSource[]; PlaySessionId: string }>(`/Items/${itemId}/PlaybackInfo`, {
    method: 'POST',
    query: { userId: s.userId },
    body: {
      UserId: s.userId,
      DeviceProfile: opts.airplay ? airplayProfile() : deviceProfile(),
      StartTimeTicks: opts.startTicks ?? 0,
      AudioStreamIndex: opts.audioIndex,
      SubtitleStreamIndex: opts.subtitleIndex,
      // Jellyfin ignores the track choice unless it is told which file it is for. An item's main file has the item's id.
      MediaSourceId: opts.mediaSourceId ?? (picked ? (lastSource.get(itemId) ?? itemId) : undefined),
      MaxStreamingBitrate: opts.maxBitrate ?? 120_000_000,
      // with AirPlay + subtitles, go through HLS so the subtitles ride along in the manifest
      EnableDirectPlay: !reencode && !(opts.airplay && opts.subtitleIndex !== undefined && opts.subtitleIndex >= 0),
      EnableDirectStream: !reencode,
      EnableTranscoding: true,
      AllowVideoStreamCopy: !reencode,
      AllowAudioStreamCopy: true,
      AutoOpenLiveStream: true,
    },
  });
  // Absolute URLs when handing off to another device (AirPlay): it must reach the server by itself.
  const base = opts.base ?? JF;
  const src = info.MediaSources[0];
  if (!src) throw new Error('No playable source');
  lastSource.set(itemId, src.Id);
  // A burned-in (Encode) subtitle forces a transcode even if the file itself could direct play.
  const subStream = src.MediaStreams?.find((m) => m.Index === opts.subtitleIndex);
  const needsBurn = subStream && (subStream.DeliveryMethod === 'Encode' || (opts.airplay && subStream.DeliveryMethod === 'Hls'));
  if (src.SupportsDirectPlay && !needsBurn && !src.TranscodingUrl) {
    const url = `${base}/Videos/${itemId}/stream?static=true&mediaSourceId=${src.Id}&playSessionId=${info.PlaySessionId}&ApiKey=${s.token}`;
    return { url, isHls: false, playMethod: 'DirectPlay', playSessionId: info.PlaySessionId, source: src, offsetSeconds: 0 };
  }
  if (src.TranscodingUrl) {
    return {
      url: `${base}${src.TranscodingUrl}`,
      isHls: src.TranscodingUrl.includes('.m3u8'),
      playMethod: src.TranscodingUrl.includes('Transcode') || !src.SupportsDirectStream ? 'Transcode' : 'DirectStream',
      playSessionId: info.PlaySessionId,
      source: src,
      offsetSeconds: 0,
    };
  }
  const url = `${base}/Videos/${itemId}/stream?static=true&mediaSourceId=${src.Id}&playSessionId=${info.PlaySessionId}&ApiKey=${s.token}`;
  return { url, isHls: false, playMethod: 'DirectPlay', playSessionId: info.PlaySessionId, source: src, offsetSeconds: 0 };
}

interface Report {
  ItemId: string;
  MediaSourceId: string;
  PlaySessionId: string;
  PositionTicks: number;
  IsPaused?: boolean;
  PlayMethod?: string;
  AudioStreamIndex?: number;
  SubtitleStreamIndex?: number;
  CanSeek?: boolean;
}
export const reportStart = (r: Report) => jf('/Sessions/Playing', { method: 'POST', body: { ...r, CanSeek: true } }).catch(() => {});
export const reportProgress = (r: Report) => jf('/Sessions/Playing/Progress', { method: 'POST', body: r }).catch(() => {});
export const reportStopped = (r: Report) => {
  // keepalive so the final position is saved even when the tab closes
  const s = maybeSession();
  if (!s) return Promise.resolve(undefined);
  return partingRequest(`${JF}/Sessions/Playing/Stopped`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: authHeader(s.token) },
    body: JSON.stringify(r),
  });
};
export const stopEncoding = (playSessionId: string) => {
  const s = maybeSession();
  if (!s) return Promise.resolve(undefined);
  return partingRequest(`${JF}/Videos/ActiveEncodings${qs({ deviceId: deviceId(), playSessionId })}`, { method: 'DELETE', headers: { Authorization: authHeader(s.token) } });
};

/** Another signed-in Jellyfin app that can be told to play something. */
export interface CastTarget {
  Id: string;
  DeviceId: string;
  DeviceName: string;
  Client: string;
  LastActivityDate?: string;
}
/** This user's other open apps. Admins could control everyone's, but nobody wants a movie on a friend's TV. */
export async function castTargets(): Promise<CastTarget[]> {
  const { userId } = session();
  const all = await jf<(CastTarget & { UserId?: string; SupportsRemoteControl?: boolean; PlayableMediaTypes?: string[] })[]>('/Sessions', {
    query: { controllableByUserId: userId },
  });
  const isTv = (t: CastTarget) => /TV|Roku|Vizio|webOS|Tizen/i.test(`${t.DeviceName} ${t.Client}`);
  return all
    .filter((x) => x.UserId === userId && x.DeviceId !== deviceId() && x.SupportsRemoteControl && x.PlayableMediaTypes?.includes('Video'))
    .sort((a, b) => Number(isTv(b)) - Number(isTv(a)) || a.DeviceName.localeCompare(b.DeviceName));
}
export const playOn = (sessionId: string, itemId: string, startTicks: number) =>
  jf(`/Sessions/${sessionId}/Playing`, { method: 'POST', query: { playCommand: 'PlayNow', itemIds: itemId, startPositionTicks: startTicks } });

let lastNet: { bps: number; at: number } | null = null;
/**
 * Real download speed from the server to this browser, through the same path playback uses
 * (LAN, Tailscale or Cloudflare): reads up to 8 MB of the original file for at most 4 seconds.
 * Timing starts at the first byte, so server start-up delay is not counted as slowness.
 */
export async function measureNetwork(itemId: string, mediaSourceId: string): Promise<number | undefined> {
  if (lastNet && performance.now() - lastNet.at < 120_000) return lastNet.bps;
  const s = session();
  const ctrl = new AbortController();
  const stop = window.setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(`${JF}/Videos/${itemId}/stream?static=true&mediaSourceId=${mediaSourceId}&ApiKey=${s.token}`, {
      headers: { Range: 'bytes=0-8388607' },
      cache: 'no-store',
      signal: ctrl.signal,
    });
    if (!res.ok || !res.body) return undefined;
    const reader = res.body.getReader();
    let bytes = 0;
    let t0 = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const now = performance.now();
      if (!t0) t0 = now;
      else bytes += value.byteLength;
      if (bytes >= 8_000_000 || now - t0 > 4000) break;
    }
    ctrl.abort();
    // a near-instant download (LAN) is a lower bound: count it as at least 50 ms
    const secs = Math.max((performance.now() - t0) / 1000, 0.05);
    if (!t0 || bytes < 256_000) return undefined;
    const bps = (bytes * 8) / secs;
    lastNet = { bps, at: performance.now() };
    return bps;
  } catch {
    return undefined;
  } finally {
    window.clearTimeout(stop);
  }
}
