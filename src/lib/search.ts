import type { Item } from '../api/jellyfin';

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f'\u2018\u2019`]/g, '') // accents and apostrophes: "schindlers" finds "Schindler's"
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Jellyfin's search also matches loosely (any word, overviews), so keep only results whose name has every word typed. */
export function closeMatches(items: Item[] | undefined, q: string): Item[] {
  const want = plain(q).split(' ').filter(Boolean);
  const joined = want.join('');
  return (items ?? []).filter((it) =>
    [it.Name, it.OriginalTitle].some((n) => {
      if (!n) return false;
      const have = plain(n).split(' ');
      // the second part finds names typed without their dash or space, like "spiderman"
      return want.every((w) => have.some((h) => h.startsWith(w))) || have.some((_, i) => have.slice(i).join('').startsWith(joined));
    }),
  );
}
