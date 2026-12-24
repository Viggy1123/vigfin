import type { MediaStream } from '../api/jellyfin';

// Which subtitle track to use. "Off" still shows the English lines for foreign dialogue when the video has them
// (a "forced" track), like the big streaming apps do. That track is what Off means, so it isn't listed by itself.

const KEY = 'vigfin.subs'; // remembered choice: "off", "on" (a track without a language), or a language

const isEnglish = (s: MediaStream) => /^(en|eng)(-|$)/i.test(s.Language ?? '');
const isText = (s: MediaStream) => s.DeliveryMethod === 'External' || s.DeliveryMethod === 'Hls';
const subsOf = (streams: MediaStream[] | undefined) => (streams ?? []).filter((s) => s.Type === 'Subtitle');

/** Only the foreign-language lines. Many files say so in the track's name instead of setting the flag. */
export const isForced = (s: MediaStream) => {
  const name = `${s.Title ?? ''} ${s.DisplayTitle ?? ''}`;
  return !!s.IsForced || (/\bforced\b|foreign (parts|dialog|audio)/i.test(name) && !/\b(non|not)[- ]?forced\b/i.test(name));
};

/**
 * What plays while subtitles are off: the forced English track, or one without a language, or nothing (-1).
 * Picture tracks are left out because the server would have to re-encode the whole video for a few lines.
 */
export function offTrack(streams: MediaStream[] | undefined): number {
  const forced = subsOf(streams).filter((s) => isForced(s) && isText(s));
  return (forced.find(isEnglish) ?? forced.find((s) => !s.Language || s.Language === 'und'))?.Index ?? -1;
}

/** The tracks to offer in the menu, next to Off. */
export function listedSubs(streams: MediaStream[]): MediaStream[] {
  const off = offTrack(streams);
  return subsOf(streams).filter((s) => s.Index !== off && !(isForced(s) && isEnglish(s) && isText(s)));
}

export const subsAreOff = (index: number, streams: MediaStream[]) => index === -1 || index === offTrack(streams);

/** The track a video starts with: the remembered language, else what Jellyfin picked, else off. Never a forced track in another language. */
export function startingSub(streams: MediaStream[] | undefined, serverPick: number | undefined): number {
  const pref = localStorage.getItem(KEY);
  if (pref === 'off') return offTrack(streams);
  const full = subsOf(streams).filter((s) => !isForced(s));
  const want = pref && pref !== 'on' ? full.find((s) => s.Language === pref && isText(s)) : undefined;
  return (want ?? full.find((s) => s.Index === serverPick))?.Index ?? offTrack(streams);
}

/** What to ask the server for on the first load: nothing when subtitles are off, otherwise let it pick its default. */
export const firstRequest = () => (localStorage.getItem(KEY) === 'off' ? -1 : undefined);

/** Is this track drawn into the video by the server? */
export const isBurned = (index: number | undefined, streams: MediaStream[] | undefined) => {
  const s = subsOf(streams).find((x) => x.Index === index);
  return !!s && !isText(s);
};

export function rememberSub(index: number, streams: MediaStream[]) {
  const s = subsOf(streams).find((x) => x.Index === index);
  localStorage.setItem(KEY, !s || isForced(s) ? 'off' : (s.Language ?? 'on'));
}
