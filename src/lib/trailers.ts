import { useSyncExternalStore } from 'react';
import { api, type Item } from '../api/jellyfin';
import { seerr, type SeerrDetails } from '../api/seerr';

const KEY = 'vigfin.trailers';
/** Only a mouse can hover. */
export const canHover = typeof matchMedia !== 'undefined' && matchMedia('(hover: hover) and (pointer: fine)').matches;
const subs = new Set<() => void>();

/** On unless switched off, or unless the computer asks for less motion or less data. */
export function trailersOn() {
  const set = localStorage.getItem(KEY);
  if (set) return set === 'on';
  return !matchMedia('(prefers-reduced-motion: reduce)').matches && !(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
}
export function setTrailers(on: boolean) {
  localStorage.setItem(KEY, on ? 'on' : 'off');
  subs.forEach((f) => f());
}
export const useTrailersOn = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), trailersOn);

export function youtubeId(url: string) {
  return url.match(/(?:[?&]v=|youtu\.be\/|\/embed\/|\/shorts\/|videoid=)([\w-]{11})(?![\w-])/)?.[1];
}

/** YouTube ids of an item's trailers, best first: from Jellyfin's details, otherwise from TMDB through Seerr. */
export async function trailersOf(it: Item): Promise<string[]> {
  const id = it.Type === 'Episode' ? it.SeriesId : it.Id;
  if (!id) return [];
  const full = (await api.items({ ids: id, fields: 'RemoteTrailers,ProviderIds', enableImages: false, enableUserData: false, enableTotalRecordCount: false })).Items[0];
  const own = (full?.RemoteTrailers ?? []).map((t) => youtubeId(t.Url)).filter((x) => x !== undefined);
  if (own.length) return own.slice(0, 3);
  const tmdb = full?.ProviderIds?.Tmdb;
  if (!tmdb || (full.Type !== 'Movie' && full.Type !== 'Series')) return [];
  const d = await (full.Type === 'Movie' ? seerr.movie(tmdb) : seerr.tvShow(tmdb)).catch(() => null);
  return d ? seerrTrailers(d) : [];
}

export function seerrTrailers(d: SeerrDetails): string[] {
  const videos = (d.relatedVideos ?? []).filter((v) => v.site === 'YouTube');
  return [...videos.filter((v) => v.type === 'Trailer'), ...videos.filter((v) => v.type === 'Teaser')].slice(0, 3).map((v) => v.key);
}
