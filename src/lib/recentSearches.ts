import { maybeSession } from '../api/jellyfin';

// Searches that led somewhere, newest first, kept per person on this device.
const MAX = 8;
const key = () => `vigfin.searches.${maybeSession()?.userId ?? ''}`;

export function recentSearches(): string[] {
  try {
    const l: unknown = JSON.parse(localStorage.getItem(key()) ?? '[]');
    return Array.isArray(l) ? l.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
const save = (l: string[]) => {
  try {
    localStorage.setItem(key(), JSON.stringify(l));
  } catch {
    /* storage full or blocked: recents are a nicety */
  }
};
export function rememberSearch(q: string) {
  const t = q.trim();
  if (t.length < 2) return;
  save([t, ...recentSearches().filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, MAX));
}
export function clearSearches() {
  localStorage.removeItem(key());
}
