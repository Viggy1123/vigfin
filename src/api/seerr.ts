// Seerr / Jellyseerr client through the same-origin /seerr proxy. Seerr auth is a session cookie,
// obtained by signing in with the same Jellyfin credentials.

const BASE = '/seerr/api/v1';

export class SeerrError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function call<T>(path: string, opts: { method?: string; body?: unknown; query?: Record<string, string | number | undefined> } = {}): Promise<T> {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined && v !== '') p.set(k, String(v));
  const q = p.toString();
  const res = await fetch(`${BASE}${path}${q ? `?${q}` : ''}`, {
    method: opts.method ?? 'GET',
    credentials: 'include',
    headers: opts.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok) throw new SeerrError(res.status, `Seerr ${res.status}`);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

// Seerr media status values
export const MediaStatus = { UNKNOWN: 1, PENDING: 2, PROCESSING: 3, PARTIALLY_AVAILABLE: 4, AVAILABLE: 5, BLACKLISTED: 6, DELETED: 7 } as const;
export const RequestStatus = { PENDING: 1, APPROVED: 2, DECLINED: 3, FAILED: 4, COMPLETED: 5 } as const;

export interface MediaInfo {
  id: number;
  tmdbId: number;
  status: number;
  jellyfinMediaId?: string | null;
  requests?: SeerrRequest[];
  /** per-season availability (TV) */
  seasons?: { seasonNumber: number; status: number }[];
}
export interface SeerrResult {
  id: number;
  mediaType: 'movie' | 'tv' | 'person';
  title?: string;
  name?: string;
  posterPath?: string | null;
  backdropPath?: string | null;
  overview?: string;
  releaseDate?: string;
  firstAirDate?: string;
  voteAverage?: number;
  mediaInfo?: MediaInfo;
}
export interface Paged<T> {
  page: number;
  totalPages: number;
  totalResults: number;
  results: T[];
}
export interface SeerrUser {
  id: number;
  displayName?: string;
  jellyfinUsername?: string;
  permissions: number;
}
export interface SeerrRequest {
  id: number;
  status: number;
  createdAt: string;
  type: 'movie' | 'tv';
  media: MediaInfo & { mediaType: 'movie' | 'tv' };
  requestedBy?: SeerrUser;
  seasons?: { seasonNumber: number; status: number }[];
}
export interface WatchProvider {
  iso_3166_1: string;
  flatrate?: { id: number; name: string; logoPath: string }[];
  buy?: { id: number; name: string; logoPath: string }[];
  rent?: { id: number; name: string; logoPath: string }[];
  link?: string;
}
export interface SeerrDetails extends SeerrResult {
  tagline?: string;
  runtime?: number;
  genres?: { id: number; name: string }[];
  watchProviders?: WatchProvider[];
  numberOfSeasons?: number;
  seasons?: { seasonNumber: number; name: string; episodeCount: number; airDate?: string | null; posterPath?: string | null }[];
  credits?: { cast: { id: number; name: string; character: string; profilePath?: string }[] };
  relatedVideos?: { key: string; site: string; type: string; name: string }[];
  externalIds?: { imdbId?: string };
  /** the TMDB collection (franchise) a movie belongs to */
  collection?: { id: number; name: string; posterPath?: string | null; backdropPath?: string | null } | null;
}
export interface SeerrCollection {
  id: number;
  name: string;
  overview?: string;
  posterPath?: string | null;
  backdropPath?: string | null;
  parts: SeerrResult[];
}

export const tmdbImg = (path: string | null | undefined, size: 'w185' | 'w342' | 'w500' | 'w780' | 'w1280' | 'original' = 'w342') =>
  path ? `https://image.tmdb.org/t/p/${size}${path}` : undefined;

export const seerr = {
  me: () => call<SeerrUser>('/auth/me'),
  login: (username: string, password: string) => call<SeerrUser>('/auth/jellyfin', { method: 'POST', body: { username, password } }),
  logout: () => call('/auth/logout', { method: 'POST' }).catch(() => {}),
  trending: (page = 1) => call<Paged<SeerrResult>>('/discover/trending', { query: { page } }),
  movies: (page = 1) => call<Paged<SeerrResult>>('/discover/movies', { query: { page } }),
  upcomingMovies: (page = 1) => call<Paged<SeerrResult>>('/discover/movies/upcoming', { query: { page } }),
  tv: (page = 1) => call<Paged<SeerrResult>>('/discover/tv', { query: { page } }),
  upcomingTv: (page = 1) => call<Paged<SeerrResult>>('/discover/tv/upcoming', { query: { page } }),
  genre: (type: 'movies' | 'tv', id: number, page = 1) => call<Paged<SeerrResult>>(`/discover/${type}/genre/${id}`, { query: { page } }),
  /** Discover with TMDB filters (genre, streaming service, sort), e.g. { genre: 28 } or { watchProviders: 8, watchRegion: 'US' } */
  discoverFiltered: (type: 'movies' | 'tv', filters: Record<string, string | number>, page = 1) =>
    call<Paged<SeerrResult>>(`/discover/${type}`, { query: { ...filters, page } }),
  // Seerr wants spaces as %20: URLSearchParams turns them into '+', which Seerr passes to TMDB literally (no results)
  searchKeyword: (query: string) => call<Paged<{ id: number; name: string }>>(`/search/keyword?query=${encodeURIComponent(query)}&page=1`),
  search: (query: string, page = 1) => call<Paged<SeerrResult>>(`/search?query=${encodeURIComponent(query)}&page=${page}`),
  movie: (id: number | string) => call<SeerrDetails>(`/movie/${id}`),
  collection: (id: number | string) => call<SeerrCollection>(`/collection/${id}`),
  tvShow: (id: number | string) => call<SeerrDetails>(`/tv/${id}`),
  recommendations: (type: 'movie' | 'tv', id: number | string) => call<Paged<SeerrResult>>(`/${type}/${id}/recommendations`, { query: { page: 1 } }),
  requests: (userId?: number, take = 40) =>
    call<{ results: SeerrRequest[] }>('/request', { query: { take, skip: 0, sort: 'added', filter: 'all', requestedBy: userId } }),
  request: (mediaType: 'movie' | 'tv', mediaId: number, seasons?: number[] | 'all') =>
    call<SeerrRequest>('/request', { method: 'POST', body: { mediaType, mediaId, ...(mediaType === 'tv' ? { seasons: seasons ?? 'all' } : {}) } }),
};

export function titleOf(r: SeerrResult) {
  return r.title ?? r.name ?? '';
}
export function yearOf(r: SeerrResult) {
  const d = r.releaseDate || r.firstAirDate;
  return d ? d.slice(0, 4) : '';
}
export function statusLabel(status?: number) {
  switch (status) {
    case MediaStatus.AVAILABLE:
      return 'Available';
    case MediaStatus.PARTIALLY_AVAILABLE:
      return 'Partially available';
    case MediaStatus.PROCESSING:
      return 'Processing';
    case MediaStatus.PENDING:
      return 'Requested';
    default:
      return '';
  }
}
export function requestStatusLabel(s: number) {
  return ['', 'Pending', 'Approved', 'Declined', 'Failed', 'Completed'][s] ?? '';
}
