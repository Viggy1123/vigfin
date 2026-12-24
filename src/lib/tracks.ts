import type { MediaStream } from '../api/jellyfin';
import { isForced } from './subtitles';

/** "eng" becomes "English". TV engines too old to know the names keep the code. */
export function languageName(code?: string): string {
  if (!code || code === 'und') return '';
  try {
    return new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' }).of(code) ?? code;
  } catch {
    return code;
  }
}

// how a text subtitle is stored makes no difference to the person reading it
const NOISE = /^(subrip|srt|ass|ssa|webvtt|vtt|mov_text|ttml|external|default|forced)$/i;
const short = (s: MediaStream) => {
  const full = s.DisplayTitle ?? '';
  return full.split(' - ').filter((p) => !NOISE.test(p.trim())).join(' - ') || languageName(s.Language) || full || `Track ${s.Index}`;
};

/** What a track is called in menus: Jellyfin's own label without the file details, unless two tracks need them to be told apart. */
export function trackLabel(s: MediaStream, all: MediaStream[] = []): string {
  const forced = s.Type === 'Subtitle' && isForced(s);
  const name = short(s);
  const twin = all.some((o) => o.Index !== s.Index && o.Type === s.Type && short(o) === name && (s.Type !== 'Subtitle' || isForced(o) === forced));
  return `${twin ? (s.DisplayTitle ?? name) : name}${forced ? ' (foreign parts only)' : ''}`;
}
