import { useSyncExternalStore } from 'react';

export const THEMES = [
  { id: 'vig', label: "Vig's (default)", swatch: 'linear-gradient(135deg,#8b5cf6,#22d3ee)' },
  { id: 'netflix', label: 'Netflix style', swatch: '#e50914' },
  { id: 'apple', label: 'Apple TV style', swatch: 'linear-gradient(135deg,#f5f5f7,#8e8e93)' },
  { id: 'prime', label: 'Prime Video style', swatch: '#1a98ff' },
  { id: 'disney', label: 'Disney+ style', swatch: 'linear-gradient(135deg,#0b1e5b,#1fb5c9)' },
] as const;
export type ThemeId = (typeof THEMES)[number]['id'];

const KEY = 'vigfin.theme';
let current: ThemeId = (localStorage.getItem(KEY) as ThemeId) || 'vig';
if (!THEMES.some((t) => t.id === current)) current = 'vig';
const subs = new Set<() => void>();

/** Called before first render so there is no flash of the wrong theme. */
export function applyTheme(id: ThemeId = current) {
  document.documentElement.dataset.theme = id;
  const meta = document.querySelector('meta[name=theme-color]');
  meta?.setAttribute('content', id === 'netflix' ? '#141414' : id === 'apple' ? '#000000' : id === 'prime' ? '#0f171e' : id === 'disney' ? '#1a1d29' : '#0b0b0e');
}
export function setTheme(id: ThemeId) {
  current = id;
  localStorage.setItem(KEY, id);
  applyTheme(id);
  subs.forEach((f) => f());
}
export function useTheme() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => current,
  );
}
