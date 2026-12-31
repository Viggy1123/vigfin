import { authHeader, jf, maybeSession, session, partingRequest, JF, type MediaSource } from './jellyfin';
import { deviceProfile } from './playback';

// Live TV (Jellyfin tuners, e.g. ErsatzTV channels): channel list, guide programs, and a live stream.

export interface Channel {
  Id: string;
  Name: string;
  Number?: string;
  ChannelNumber?: string;
  ImageTags?: Record<string, string>;
  UserData?: { IsFavorite?: boolean };
  CurrentProgram?: Program;
}

export interface Program {
  Id: string;
  ChannelId: string;
  Name: string;
  EpisodeTitle?: string;
  Overview?: string;
  StartDate: string;
  EndDate: string;
  IsMovie?: boolean;
  IsSeries?: boolean;
  IsNews?: boolean;
  IsSports?: boolean;
  IsKids?: boolean;
  ProductionYear?: number;
  OfficialRating?: string;
  IndexNumber?: number;
  ParentIndexNumber?: number;
  Genres?: string[];
  ImageTags?: Record<string, string>;
  ChannelPrimaryImageTag?: string;
}

const uid = () => session().userId;

export const live = {
  channels: () =>
    jf<{ Items: Channel[] }>('/LiveTv/Channels', {
      query: { userId: uid(), enableImages: true, enableImageTypes: 'Primary', addCurrentProgram: true, enableUserData: true, fields: 'ChannelInfo' },
    }).then((r) => r.Items.sort((a, b) => num(a) - num(b) || a.Name.localeCompare(b.Name))),
  programs: (channelIds: string[], from: Date, to: Date) =>
    jf<{ Items: Program[] }>('/LiveTv/Programs', {
      method: 'POST',
      body: {
        UserId: uid(),
        ChannelIds: channelIds,
        MinEndDate: from.toISOString(),
        MaxStartDate: to.toISOString(),
        SortBy: ['StartDate'],
        EnableImages: true,
        EnableImageTypes: ['Primary'],
        ImageTypeLimit: 1,
        Fields: ['Overview', 'Genres'],
        EnableTotalRecordCount: false,
      },
    }).then((r) => r.Items),
  favorite: (channelId: string, on: boolean) =>
    jf(`/UserFavoriteItems/${channelId}`, { method: on ? 'POST' : 'DELETE', query: { userId: uid() } }),
};

export const num = (c: Channel) => parseFloat(c.ChannelNumber ?? c.Number ?? '') || 9999;
export const chNum = (c: Channel) => c.ChannelNumber ?? c.Number ?? '';

// Vigfin ships its own matching logo set; use it by channel name so the guide stays
// consistent even when Jellyfin still has an older cached channel image.
const OWN_LOGOS = new Set(['sitcoms', 'cartoons', 'tv-drama', 'crime-tv', 'reality-tv', 'sci-fi-tv', 'comedy', 'action', 'horror', 'sci-fi', 'thriller', 'drama', 'family', 'romance', 'crime', 'adventure', 'documentaries', 'christmas']);
export function channelLogo(c: Channel, h = 80) {
  const slug = (c.Name ?? '').trim().toLowerCase().replace(/\s+/g, '-');
  if (OWN_LOGOS.has(slug)) return `/channel-logos/${slug}.png`;
  return c.ImageTags?.Primary ? `${JF}/Items/${c.Id}/Images/Primary?tag=${c.ImageTags.Primary}&fillHeight=${h}&quality=90` : undefined;
}
export function programImage(p: Program, w = 400) {
  return p.ImageTags?.Primary ? `${JF}/Items/${p.Id}/Images/Primary?tag=${p.ImageTags.Primary}&fillWidth=${w}&quality=85` : undefined;
}
/** A tiny copy, stretched into a soft backdrop behind art that does not fill its frame (guide art is often a tall poster). */
export const programBackdrop = (p: Program) => programImage(p, 40);
export function programSub(p: Program) {
  if (p.IsMovie) return [p.ProductionYear, p.OfficialRating].filter(Boolean).join(' · ');
  const se = p.ParentIndexNumber && p.IndexNumber ? `S${p.ParentIndexNumber} E${p.IndexNumber}` : '';
  return [se, p.EpisodeTitle].filter(Boolean).join(' · ');
}

export interface LivePlan {
  url: string;
  playSessionId: string;
  liveStreamId?: string;
  source: MediaSource & { LiveStreamId?: string };
}

/**
 * Open a channel. Live streams always go through Jellyfin's HLS remux (video and audio are copied, so it
 * costs almost no CPU) because a raw tuner stream can't be played by browsers directly.
 */
// Jellyfin only considers MPEG-TS transcoding profiles for live TV (UseMostCompatibleTranscodingProfile),
// so without one it falls back to a raw .ts stream the browser can't play. Offer an HLS + TS profile first.
function liveProfile() {
  const prof = deviceProfile();
  return {
    ...prof,
    DirectPlayProfiles: [],
    TranscodingProfiles: [
      { Container: 'ts', Type: 'Video', Protocol: 'hls', Context: 'Streaming', VideoCodec: 'h264', AudioCodec: 'aac', MaxAudioChannels: '2', MinSegments: 1, SegmentLength: 2, BreakOnNonKeyFrames: true },
      ...prof.TranscodingProfiles,
    ],
  };
}

export async function openChannel(channelId: string): Promise<LivePlan> {
  const info = await jf<{ MediaSources: LivePlan['source'][]; PlaySessionId: string }>(`/Items/${channelId}/PlaybackInfo`, {
    method: 'POST',
    query: { userId: uid() },
    body: {
      UserId: uid(),
      DeviceProfile: liveProfile(),
      MaxStreamingBitrate: 120_000_000,
      EnableDirectPlay: false,
      EnableDirectStream: false,
      EnableTranscoding: true,
      AllowVideoStreamCopy: true,
      AllowAudioStreamCopy: true,
      AutoOpenLiveStream: true,
    },
  });
  const src = info.MediaSources[0];
  if (!src?.TranscodingUrl) throw new Error('This channel is not available right now');
  return { url: `${JF}${src.TranscodingUrl}`, playSessionId: info.PlaySessionId, liveStreamId: src.LiveStreamId, source: src };
}

export function closeChannel(p: LivePlan, channelId?: string) {
  const s = maybeSession();
  if (!s) return;
  // full client header (Client/Device/DeviceId/Token): a bare Token header can be refused, which left channels encoding
  const headers = { Authorization: authHeader(s.token), 'Content-Type': 'application/json' };
  const did = localStorage.getItem('vigfin.device') ?? '';
  const send = (path: string, method: string, body?: unknown) =>
    partingRequest(`${JF}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  send(`/Videos/ActiveEncodings?deviceId=${encodeURIComponent(did)}&playSessionId=${encodeURIComponent(p.playSessionId)}`, 'DELETE');
  if (p.liveStreamId) {
    send(`/LiveStreams/Close?liveStreamId=${encodeURIComponent(p.liveStreamId)}`, 'POST');
    // Jellyfin also closes the tuner stream when it hears playback stopped. Channels are not library items, so this marks nothing watched.
    if (channelId) send('/Sessions/Playing/Stopped', 'POST', { ItemId: channelId, PlaySessionId: p.playSessionId, LiveStreamId: p.liveStreamId, MediaSourceId: p.source.Id });
  }
}
