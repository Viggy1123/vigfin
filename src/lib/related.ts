import type { Item } from '../api/jellyfin';

// Which titles in the library go with which, from their tags and genres. Jellyfin's own "similar" list only finds a few
// titles and shuffles ties, so rows would be thin and change on every visit.

type Vector = Map<string, number>;
const vectors = new WeakMap<Item[], Map<string, Vector>>();

/** A tag counts for more the fewer titles have it. Vectors have length 1, so comparing two is one sum. */
function vectorsOf(items: Item[]) {
  let all = vectors.get(items);
  if (all) return all;
  const terms = (it: Item) => [...new Set([...(it.Tags ?? []).map((x) => `t:${x.toLowerCase()}`), ...(it.Genres ?? []).map((x) => `g:${x}`)])];
  const seen = new Map<string, number>();
  for (const it of items) for (const x of terms(it)) seen.set(x, (seen.get(x) ?? 0) + 1);
  all = new Map();
  for (const it of items) {
    const v: Vector = new Map();
    let sum = 0;
    for (const x of terms(it)) {
      const w = Math.log(1 + items.length / seen.get(x)!);
      v.set(x, w);
      sum += w * w;
    }
    for (const [x, w] of v) v.set(x, w / Math.sqrt(sum));
    all.set(it.Id, v);
  }
  vectors.set(items, all);
  return all;
}

export const tmdbKey = (it: Item) => `${it.Type === 'Series' ? 'tv' : 'movie'}:${it.ProviderIds?.Tmdb}`;

/** Titles that go with `seed`, best first. `recommended` (tmdbKey, best first) is what TMDB's viewers liked next. */
export function related(items: Item[], seed: Item, recommended: string[] = []): Item[] {
  const all = vectorsOf(items);
  const from = all.get(seed.Id);
  if (!from) return [];
  const rank = new Map(recommended.map((k, i) => [k, i]));
  const out: { it: Item; score: number }[] = [];
  for (const it of items) {
    if (it.Id === seed.Id) continue;
    let score = 0;
    const v = all.get(it.Id)!;
    for (const [x, w] of from) score += w * (v.get(x) ?? 0);
    const r = rank.get(tmdbKey(it));
    if (r !== undefined) score += 0.5 - (0.3 * r) / rank.size;
    if (score < 0.12) continue;
    if (it.Type === seed.Type) score += 0.03;
    out.push({ it, score: score + (it.CommunityRating ?? 5) / 100 });
  }
  return out.sort((a, b) => b.score - a.score).map((x) => x.it);
}

/** Watched already, or on the go (that is what Continue Watching is for). */
const started = (it: Item) => !!(it.UserData?.Played || it.UserData?.PlayedPercentage || it.UserData?.PlaybackPositionTicks);

export const MIN_PICKS = 5;

/** Last watched titles that have enough company in the library, newest first. A show counts once, however many episodes. */
export function seedsFrom(items: Item[], watched: Item[], count: number): Item[] {
  const byId = new Map(items.map((it) => [it.Id, it]));
  const seen = new Set(watched.map((w) => w.SeriesId ?? w.Id));
  const seeds: Item[] = [];
  for (const id of seen) {
    const it = byId.get(id);
    if (it && related(items, it).filter((x) => !started(x) && !seen.has(x.Id)).length >= MIN_PICKS) seeds.push(it);
    if (seeds.length === count) break;
  }
  return seeds;
}

/** One list of picks per seed. No title is in two of them, and nothing already watched is in any. */
export function picksFor(items: Item[], watched: Item[], seeds: { seed: Item; recommended?: string[] }[], limit = 24): Item[][] {
  const used = new Set(watched.map((w) => w.SeriesId ?? w.Id));
  return seeds.map(({ seed, recommended }) => {
    const picks = related(items, seed, recommended).filter((it) => !started(it) && !used.has(it.Id)).slice(0, limit);
    picks.forEach((it) => used.add(it.Id));
    return picks;
  });
}
