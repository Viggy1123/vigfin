// Thin, typed Jellyfin client. Everything goes through the same-origin /jf proxy (nginx in prod, Vite in dev),
// so there is no CORS and images can be cached server side.

export const JF = '/jf';
const CLIENT = 'Vigfin';
const VERSION = '0.1.0';

export interface Session {
  token: string;
  userId: string;
  userName: string;
  serverName?: string;
}

const SESSION_KEY = 'vigfin.session';
export function loadSession(): Session | null {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY) || 'null');
  } catch {
    return null;
  }
}
export function saveSession(s: Session | null, remember = true) {
  localStorage.removeItem(SESSION_KEY);
  sessionStorage.removeItem(SESSION_KEY);
  if (s) (remember ? localStorage : sessionStorage).setItem(SESSION_KEY, JSON.stringify(s));
}

export function deviceId(): string {
  let id = localStorage.getItem('vigfin.device');
  if (!id) {
    id = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem('vigfin.device', id);
  }
  return id;
}

function deviceName() {
  const ua = navigator.userAgent;
  if ('VigfinAndroid' in window) return /AFT/.test(ua) ? 'Vigfin Fire TV' : 'Vigfin Android TV';
  if (/Tizen/i.test(ua)) return 'Vigfin Samsung TV';
  if (/Web0S|webOS/i.test(ua)) return 'Vigfin LG TV';
  if (/VIZIO|SmartCast/i.test(ua)) return 'Vigfin Vizio TV';
  if (/iPhone|iPad/.test(ua)) return 'Vigfin iOS';
  if (/Android/.test(ua)) return 'Vigfin Android';
  if (/Mac/.test(ua)) return 'Vigfin Mac';
  if (/Windows/.test(ua)) return 'Vigfin Windows';
  return 'Vigfin Web';
}

export function authHeader(token?: string) {
  let h = `MediaBrowser Client="${CLIENT}", Device="${deviceName()}", DeviceId="${deviceId()}", Version="${VERSION}"`;
  if (token) h += `, Token="${token}"`;
  return h;
}

let current: Session | null = loadSession();
export function setCurrentSession(s: Session | null) {
  current = s;
}
export function session() {
  if (!current) throw new Error('Not signed in');
  return current;
}

/** The session, or null after signing out. For clean-up that also runs then. */
export const maybeSession = () => current;

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

let onUnauthorized: () => void = () => {};
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

type Query = Record<string, string | number | boolean | undefined | null | string[]>;
export function qs(q?: Query) {
  if (!q) return '';
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (v === undefined || v === null || v === '') continue;
    p.set(k, Array.isArray(v) ? v.join(',') : String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

export async function jf<T = unknown>(path: string, opts: { method?: string; query?: Query; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const res = await fetch(`${JF}${path}${qs(opts.query)}`, {
    method: opts.method ?? 'GET',
    headers: {
      Authorization: authHeader(current?.token),
      ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    signal: opts.signal,
  });
  if (res.status === 401 && current) onUnauthorized();
  if (!res.ok) throw new HttpError(res.status, `${res.status} ${res.statusText}`);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/**
 * Request sent while leaving a page. `keepalive` lets it finish after the tab closes, but older TV engines
 * (Chromium 68 on 2020 LG sets) reject it outright, so fall back to a normal request.
 */
export function partingRequest(url: string, init: RequestInit) {
  return fetch(url, { ...init, keepalive: true })
    .catch(() => fetch(url, init))
    .catch(() => undefined);
}

// ---------- Types (only the fields we use) ----------
export interface UserData {
  PlaybackPositionTicks?: number;
  PlayedPercentage?: number;
  UnplayedItemCount?: number;
  Played?: boolean;
  IsFavorite?: boolean;
  Likes?: boolean | null;
}
export interface MediaStream {
  Index: number;
  Type: 'Video' | 'Audio' | 'Subtitle' | string;
  Codec?: string;
  Language?: string;
  DisplayTitle?: string;
  Title?: string;
  IsDefault?: boolean;
  IsExternal?: boolean;
  IsForced?: boolean;
  DeliveryMethod?: string;
  DeliveryUrl?: string;
  Height?: number;
}
export interface MediaSource {
  Id: string;
  Container?: string;
  Size?: number;
  Bitrate?: number;
  MediaStreams?: MediaStream[];
  SupportsDirectPlay?: boolean;
  SupportsDirectStream?: boolean;
  TranscodingUrl?: string;
  DefaultAudioStreamIndex?: number;
  DefaultSubtitleStreamIndex?: number;
}
export interface Person {
  Id: string;
  Name: string;
  Role?: string;
  Type?: string;
  PrimaryImageTag?: string;
}
export interface Segment {
  type: string; // Intro, Outro, Recap, Preview, Commercial
  start: number; // seconds
  end: number;
}
export interface Item {
  Id: string;
  Name: string;
  OriginalTitle?: string;
  Type: string;
  CollectionType?: string;
  ProductionYear?: number;
  EndDate?: string;
  PremiereDate?: string;
  Status?: string;
  CommunityRating?: number;
  CriticRating?: number;
  OfficialRating?: string;
  RunTimeTicks?: number;
  Overview?: string;
  Genres?: string[];
  Tags?: string[];
  Studios?: { Name: string }[];
  People?: Person[];
  ImageTags?: Record<string, string>;
  BackdropImageTags?: string[];
  ParentBackdropItemId?: string;
  ParentBackdropImageTags?: string[];
  ParentLogoItemId?: string;
  ParentLogoImageTag?: string;
  ParentThumbItemId?: string;
  ParentThumbImageTag?: string;
  SeriesId?: string;
  SeriesName?: string;
  SeriesPrimaryImageTag?: string;
  SeasonId?: string;
  IndexNumber?: number;
  ParentIndexNumber?: number;
  ChildCount?: number;
  UserData?: UserData;
  MediaSources?: MediaSource[];
  ProviderIds?: Record<string, string>;
  RemoteTrailers?: { Url: string }[];
  PrimaryImageAspectRatio?: number;
  Taglines?: string[];
  Chapters?: { StartPositionTicks: number; Name?: string }[];
  /** mediaSourceId -> width -> tile sheet info (Jellyfin 10.9+) */
  Trickplay?: Record<string, Record<string, TrickplayInfo>>;
}
export interface TrickplayInfo {
  Width: number;
  Height: number;
  TileWidth: number;
  TileHeight: number;
  ThumbnailCount: number;
  Interval: number;
}
export interface ItemsResult {
  Items: Item[];
  TotalRecordCount: number;
}

export const FIELDS = 'PrimaryImageAspectRatio,ProductionYear,EndDate,Status,CommunityRating,ChildCount,Genres';
/** Rows that show hover previews also need the synopsis. */
export const ROW_FIELDS = `${FIELDS},Overview`;

// ---------- Auth ----------
export async function authenticate(username: string, password: string) {
  return jf<{ AccessToken: string; User: { Id: string; Name: string }; ServerId: string }>('/Users/AuthenticateByName', {
    method: 'POST',
    body: { Username: username, Pw: password },
  });
}
export async function quickConnectEnabled() {
  return jf<boolean>('/QuickConnect/Enabled').catch(() => false);
}
export async function quickConnectInitiate() {
  return jf<{ Secret: string; Code: string }>('/QuickConnect/Initiate', { method: 'POST' });
}
export async function quickConnectState(secret: string) {
  return jf<{ Authenticated: boolean }>('/QuickConnect/Connect', { query: { secret } });
}
export async function quickConnectAuth(secret: string) {
  return jf<{ AccessToken: string; User: { Id: string; Name: string } }>('/Users/AuthenticateWithQuickConnect', {
    method: 'POST',
    body: { Secret: secret },
  });
}
export async function publicInfo() {
  return jf<{ ServerName: string; Version: string }>('/System/Info/Public');
}
export async function logout() {
  await jf('/Sessions/Logout', { method: 'POST' }).catch(() => {});
}

// ---------- Browse ----------
const uid = () => session().userId;

export const api = {
  views: () => jf<ItemsResult>('/UserViews', { query: { userId: uid() } }),
  resume: (limit = 24) =>
    jf<ItemsResult>('/UserItems/Resume', {
      query: { userId: uid(), limit, mediaTypes: 'Video', fields: ROW_FIELDS, imageTypeLimit: 1 },
    }),
  nextUp: (limit = 24) =>
    jf<ItemsResult>('/Shows/NextUp', { query: { userId: uid(), limit, fields: ROW_FIELDS, enableResumable: false, imageTypeLimit: 1 } }),
  latest: (parentId: string, limit = 24) =>
    jf<Item[]>('/Items/Latest', { query: { userId: uid(), parentId, limit, fields: ROW_FIELDS, groupItems: true, imageTypeLimit: 1 } }),
  item: (id: string) =>
    jf<Item>(`/Items/${id}`, { query: { userId: uid() } }),
  items: (query: Query, signal?: AbortSignal) =>
    jf<ItemsResult>('/Items', { query: { userId: uid(), fields: FIELDS, imageTypeLimit: 1, enableTotalRecordCount: true, ...query }, signal }),
  /** Every movie's TMDB id -> Jellyfin id (light: no images, no user data). */
  movieTmdbIndex: async () => {
    const r = await jf<ItemsResult>('/Items', {
      query: { userId: uid(), includeItemTypes: 'Movie', recursive: true, fields: 'ProviderIds', enableImages: false, enableUserData: false, enableTotalRecordCount: false },
    });
    const map = new Map<number, string>();
    for (const it of r.Items) {
      const t = Number(it.ProviderIds?.Tmdb);
      if (t) map.set(t, it.Id);
    }
    return map;
  },
  /** Every movie and show with its tags and summary, for picking titles in the browser. About 1 KB per title. */
  catalog: () =>
    jf<ItemsResult>('/Items', {
      query: { userId: uid(), includeItemTypes: 'Movie,Series', recursive: true, fields: `${ROW_FIELDS},Tags,ProviderIds`, imageTypeLimit: 1, enableImageTypes: 'Primary,Thumb,Backdrop,Logo', enableTotalRecordCount: false },
    }).then((r) => r.Items),
  /** What was watched last, newest first: movies and episodes. */
  watched: (limit = 60) =>
    jf<ItemsResult>('/Items', {
      query: { userId: uid(), includeItemTypes: 'Movie,Episode', recursive: true, filters: 'IsPlayed', sortBy: 'DatePlayed', sortOrder: 'Descending', limit, enableImages: false, enableTotalRecordCount: false },
    }).then((r) => r.Items),
  /** Cast and crew by name. (Jellyfin 10.11 finds nobody when /Items is asked for people.) */
  people: (searchTerm: string, signal?: AbortSignal) => jf<ItemsResult>('/Persons', { query: { userId: uid(), searchTerm, limit: 30, fields: FIELDS, imageTypeLimit: 1 }, signal }),
  /** Genre names used in a library (or everywhere). */
  genres: (query: Query) => jf<{ Genres?: string[] }>('/Items/Filters', { query: { userId: uid(), ...query } }).then((r) => [...(r?.Genres ?? [])].sort((a, b) => a.localeCompare(b))),
  featured: (limit = 10) =>
    jf<ItemsResult>('/Items', {
      query: { userId: uid(), includeItemTypes: 'Movie,Series', recursive: true, sortBy: 'Random', limit, imageTypes: 'Backdrop,Logo', fields: `${FIELDS},Overview,Genres,OfficialRating,RunTimeTicks`, imageTypeLimit: 1 },
    }),
  /** The episode after this one, across seasons, watched or not. */
  episodeAfter: async (seriesId: string, episodeId: string): Promise<Item | null> => {
    const r = await jf<ItemsResult>(`/Shows/${seriesId}/Episodes`, { query: { userId: uid(), startItemId: episodeId, limit: 2, fields: 'PrimaryImageAspectRatio' } });
    return r.Items.find((e) => e.Id !== episodeId) ?? null;
  },
  /** Where watching starts: the next unwatched episode, or the first one when a show is new or finished. */
  startEpisode: async (seriesId: string): Promise<Item | null> => {
    const next = (await api.nextUpFor(seriesId)).Items[0];
    if (next) return next;
    const all = await jf<ItemsResult>(`/Shows/${seriesId}/Episodes`, { query: { userId: uid(), limit: 60 } });
    return all.Items.find((e) => (e.ParentIndexNumber ?? 0) > 0) ?? all.Items[0] ?? null;
  },
  nextUpFor: (seriesId: string) => jf<ItemsResult>('/Shows/NextUp', { query: { userId: uid(), seriesId, limit: 1, enableResumable: true } }),
  personItems: (personId: string) =>
    jf<ItemsResult>('/Items', { query: { userId: uid(), personIds: personId, recursive: true, includeItemTypes: 'Movie,Series', sortBy: 'PremiereDate', sortOrder: 'Descending', fields: FIELDS, imageTypeLimit: 1 } }),
  similar: (id: string) => jf<ItemsResult>(`/Items/${id}/Similar`, { query: { userId: uid(), limit: 18, fields: FIELDS } }),
  seasons: (seriesId: string) => jf<ItemsResult>(`/Shows/${seriesId}/Seasons`, { query: { userId: uid(), fields: FIELDS } }),
  episodes: (seriesId: string, seasonId: string) =>
    jf<ItemsResult>(`/Shows/${seriesId}/Episodes`, { query: { userId: uid(), seasonId, fields: 'Overview,PrimaryImageAspectRatio' } }),
  setFavorite: (id: string, fav: boolean) => jf<UserData>(`/UserFavoriteItems/${id}`, { method: fav ? 'POST' : 'DELETE', query: { userId: uid() } }),
  setPlayed: (id: string, played: boolean) => jf<UserData>(`/UserPlayedItems/${id}`, { method: played ? 'POST' : 'DELETE', query: { userId: uid() } }),
  top10: (type: 'Movie' | 'Series') => {
    const y = new Date().getFullYear();
    return jf<ItemsResult>('/Items', {
      query: { userId: uid(), includeItemTypes: type, recursive: true, sortBy: 'CommunityRating,SortName', sortOrder: 'Descending', years: [y, y - 1, y - 2, y - 3].map(String), limit: 10, fields: ROW_FIELDS, imageTypeLimit: 1 },
    });
  },
  rowItems: (query: Query) => jf<ItemsResult>('/Items', { query: { userId: uid(), recursive: true, fields: ROW_FIELDS, imageTypeLimit: 1, limit: 24, ...query } }),
  quickConnectAuthorize: (code: string) => jf<boolean>('/QuickConnect/Authorize', { method: 'POST', query: { code, userId: uid() } }),
  /** Skippable parts (intro, recap, credits...): Jellyfin media segments, filled by the Intro Skipper plugin. */
  segments: async (id: string): Promise<Segment[]> => {
    try {
      const r = await jf<{ Items: { Type: string; StartTicks: number; EndTicks: number }[] }>(`/MediaSegments/${id}`);
      if (r.Items?.length) return r.Items.map((x) => ({ type: x.Type, start: x.StartTicks / TICKS_PER_SEC, end: x.EndTicks / TICKS_PER_SEC }));
    } catch {
      /* older server: try the plugin's own endpoint */
    }
    try {
      const r = await jf<Record<string, { Start: number; End: number; Valid?: boolean }>>(`/Episode/${id}/IntroSkipperSegments`);
      const map: Record<string, string> = { Introduction: 'Intro', Credits: 'Outro', Recap: 'Recap', Preview: 'Preview' };
      return Object.entries(r ?? {})
        .filter(([k, v]) => map[k] && v && v.Valid !== false && v.End > v.Start)
        .map(([k, v]) => ({ type: map[k], start: v.Start, end: v.End }));
    } catch {
      return [];
    }
  },
  /** Trickplay sheet info, asked for explicitly (some servers leave it off the full item). */
  trickplay: (id: string) =>
    jf<ItemsResult>('/Items', { query: { userId: uid(), ids: id, fields: 'Trickplay,MediaSources' } }).then((r) => r.Items[0]?.Trickplay ?? null),
  me: () => jf<{ Id: string; Name: string; Policy?: { IsAdministrator?: boolean; EnableContentDeletion?: boolean } }>('/Users/Me'),
  hideFromResume: (id: string) => jf<UserData>(`/UserItems/${id}/UserData`, { method: 'POST', query: { userId: uid() }, body: { PlaybackPositionTicks: 0 } }),
  collections: () => jf<ItemsResult>('/Items', { query: { userId: uid(), includeItemTypes: 'BoxSet', recursive: true, sortBy: 'SortName', limit: 500 } }),
  addToCollection: (collectionId: string, ids: string) => jf(`/Collections/${collectionId}/Items`, { method: 'POST', query: { ids } }),
  createCollection: (name: string, ids: string) => jf<{ Id: string }>('/Collections', { method: 'POST', query: { name, ids } }),
  playlists: () => jf<ItemsResult>('/Items', { query: { userId: uid(), includeItemTypes: 'Playlist', recursive: true, sortBy: 'SortName', limit: 500 } }),
  addToPlaylist: (playlistId: string, ids: string) => jf(`/Playlists/${playlistId}/Items`, { method: 'POST', query: { ids, userId: uid() } }),
  createPlaylist: (name: string, ids: string) => jf<{ Id: string }>('/Playlists', { method: 'POST', body: { Name: name, Ids: [ids], UserId: uid(), MediaType: 'Video' } }),
  refresh: (id: string, replaceImages: boolean) =>
    jf(`/Items/${id}/Refresh`, {
      method: 'POST',
      query: { metadataRefreshMode: 'FullRefresh', imageRefreshMode: 'FullRefresh', replaceAllMetadata: false, replaceAllImages: replaceImages },
    }),
  deleteItem: (id: string) => jf(`/Items/${id}`, { method: 'DELETE' }),
  // Watchlist = Jellyfin "Likes" flag (the same storage KefinTweaks' watchlist uses).
  setLiked: (id: string, liked: boolean) =>
    liked
      ? jf<UserData>(`/UserItems/${id}/Rating`, { method: 'POST', query: { userId: uid(), likes: true } })
      : jf<UserData>(`/UserItems/${id}/Rating`, { method: 'DELETE', query: { userId: uid() } }),
};

// ---------- Images ----------
export type ImgType = 'Primary' | 'Backdrop' | 'Thumb' | 'Logo';
export function imageUrl(itemId: string, type: ImgType, opts: { tag?: string; width?: number; height?: number; quality?: number; index?: number } = {}) {
  const q: Query = { tag: opts.tag, quality: opts.quality ?? 85, fillWidth: opts.width, fillHeight: opts.height };
  return `${JF}/Items/${itemId}/Images/${type}${opts.index !== undefined ? `/${opts.index}` : ''}${qs(q)}`;
}

/**
 * Best landscape art for a card, preferring images that already carry the title (Thumb / "landscape" art).
 * Episodes use the show's thumb, like the classic home screen. When only a plain backdrop exists,
 * `logo` is returned so the card can overlay the title logo on it.
 */
export function landscapeArt(it: Item, width: number): { src?: string; logo?: string } {
  const logo = logoImage(it, Math.round(width * 0.6));
  if (it.Type === 'Episode') {
    if (it.ParentThumbItemId && it.ParentThumbImageTag) return { src: imageUrl(it.ParentThumbItemId, 'Thumb', { tag: it.ParentThumbImageTag, width }) };
    if (it.ParentBackdropItemId && it.ParentBackdropImageTags?.length)
      return { src: imageUrl(it.ParentBackdropItemId, 'Backdrop', { tag: it.ParentBackdropImageTags[0], width, index: 0 }), logo };
    if (it.ImageTags?.Primary) return { src: imageUrl(it.Id, 'Primary', { tag: it.ImageTags.Primary, width }) };
    return {};
  }
  if (it.ImageTags?.Thumb) return { src: imageUrl(it.Id, 'Thumb', { tag: it.ImageTags.Thumb, width }) };
  if (it.BackdropImageTags?.length) return { src: imageUrl(it.Id, 'Backdrop', { tag: it.BackdropImageTags[0], width, index: 0 }), logo };
  if (it.ParentThumbItemId && it.ParentThumbImageTag) return { src: imageUrl(it.ParentThumbItemId, 'Thumb', { tag: it.ParentThumbImageTag, width }) };
  if (it.ParentBackdropItemId && it.ParentBackdropImageTags?.length)
    return { src: imageUrl(it.ParentBackdropItemId, 'Backdrop', { tag: it.ParentBackdropImageTags[0], width, index: 0 }), logo };
  if (it.ImageTags?.Primary) return { src: imageUrl(it.Id, 'Primary', { tag: it.ImageTags.Primary, width }) };
  return {};
}
export function posterImage(it: Item, width: number) {
  if (it.ImageTags?.Primary) return imageUrl(it.Id, 'Primary', { tag: it.ImageTags.Primary, width });
  if (it.SeriesId && it.SeriesPrimaryImageTag) return imageUrl(it.SeriesId, 'Primary', { tag: it.SeriesPrimaryImageTag, width });
  return undefined;
}
export function backdropImage(it: Item, width: number) {
  if (it.BackdropImageTags?.length) return imageUrl(it.Id, 'Backdrop', { tag: it.BackdropImageTags[0], width, index: 0, quality: 80 });
  if (it.ParentBackdropItemId && it.ParentBackdropImageTags?.length)
    return imageUrl(it.ParentBackdropItemId, 'Backdrop', { tag: it.ParentBackdropImageTags[0], width, index: 0, quality: 80 });
  return undefined;
}
export function logoImage(it: Item, width: number) {
  if (it.ImageTags?.Logo) return imageUrl(it.Id, 'Logo', { tag: it.ImageTags.Logo, width });
  if (it.ParentLogoItemId && it.ParentLogoImageTag) return imageUrl(it.ParentLogoItemId, 'Logo', { tag: it.ParentLogoImageTag, width });
  return undefined;
}

// ---------- Formatting ----------
export const TICKS_PER_SEC = 10_000_000;
export function runtime(ticks?: number) {
  if (!ticks) return '';
  const m = Math.round(ticks / TICKS_PER_SEC / 60);
  const h = Math.floor(m / 60);
  return h ? `${h}h ${m % 60}m` : `${m}m`;
}
export function endsAt(ticks?: number, positionTicks = 0) {
  if (!ticks) return '';
  const d = new Date(Date.now() + (ticks - positionTicks) / 10_000);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
export function yearRange(it: Item) {
  if (it.Type === 'Series') {
    const start = it.ProductionYear;
    if (!start) return '';
    if (it.Status === 'Continuing') return `${start} - Present`;
    const end = it.EndDate ? new Date(it.EndDate).getFullYear() : undefined;
    return end && end !== start ? `${start} - ${end}` : `${start}`;
  }
  return it.ProductionYear ? String(it.ProductionYear) : '';
}
export function episodeLabel(it: Item) {
  if (it.Type !== 'Episode') return '';
  return `S${it.ParentIndexNumber ?? '?'}:E${it.IndexNumber ?? '?'}`;
}
