import type { Item } from '../api/jellyfin';

/** Lower case, without accents or punctuation. */
export const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f'\u2018\u2019`]/g, '') // accents and apostrophes: "schindlers" finds "Schindler's"
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Whether one of these names has every word typed. */
export function closeNames(names: (string | undefined)[], q: string): boolean {
  const want = plain(q).split(' ').filter(Boolean);
  const joined = want.join('');
  return names.some((n) => {
    if (!n) return false;
    const have = plain(n).split(' ');
    // the second part finds names typed without their dash or space, like "spiderman"
    return want.every((w) => have.some((h) => h.startsWith(w))) || have.some((_, i) => have.slice(i).join('').startsWith(joined));
  });
}

/** Jellyfin's search also matches loosely (any word, overviews), so keep only results whose name has every word typed. */
export function closeMatches(items: Item[] | undefined, q: string): Item[] {
  return (items ?? []).filter((it) => closeNames([it.Name, it.OriginalTitle], q));
}
