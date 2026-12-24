import type { Item } from '../api/jellyfin';
import { matchDescription, type Description } from './describe';
import { related } from './related';
import { plain } from './search';

// Shared by the web app and the picks service (smart/), so both answer a description the same way.

/** Whether to look for a description at all. Leftover words mean a title when there is one with them, not a description. */
export function isDescription(d: Description, titleFound: boolean | undefined) {
  const sentence = !d.understood && d.words.length > 2;
  return (d.understood || sentence) && (!d.words.length || titleFound === false);
}

/** Titles in the library that fit, best first. `cast` holds the ids of the titles with the person asked for. */
export function describedItems(catalog: Item[], d: Description, cast?: string[]): Item[] {
  let from = catalog;
  if (d.like) {
    const seed = from.find((i) => plain(i.Name) === plain(d.like!)) ?? from.find((i) => plain(i.Name).startsWith(plain(d.like!)));
    from = seed ? related(from, seed).slice(0, 60) : [];
  }
  const fit = matchDescription(from, d, cast ? new Set(cast) : undefined);
  // closest first; a plain description has its own order
  return (d.like ? from.filter((i) => fit.includes(i)) : fit).slice(0, 60);
}

/** TMDB keyword names to look up, one list per theme. Leftover words count when together they are a keyword ("surfing"). */
export const keywordLists = (d: Description) => [...d.themes.map((x) => x.keywords), ...(d.words.length ? [[d.words.join(' ')]] : [])];

/** One of each in turn, so neither crowds out the other. */
export const inTurn = <T>(a: T[], b: T[]): T[] =>
  Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i], b[i]])
    .reduce((all, x) => all.concat(x), [])
    .filter((x) => !!x);
