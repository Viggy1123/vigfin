import { useSyncExternalStore } from 'react';

/** The TV that movies go to in browsers without AirPlay: one with Vigfin open. Remembered until changed. */
export interface TvTarget {
  /** The device, not its session, which is a new one every time the TV is switched on. */
  id: string;
  name: string;
}
const KEY = 'vigfin.tv';
let raw: string | null | undefined;
let cur: TvTarget | null = null;
const subs = new Set<() => void>();

export function getTvTarget(): TvTarget | null {
  const now = localStorage.getItem(KEY);
  if (now !== raw) {
    raw = now;
    try {
      cur = now ? (JSON.parse(now) as TvTarget) : null;
    } catch {
      cur = null;
    }
  }
  return cur;
}
export function setTvTarget(t: TvTarget | null) {
  if (t) localStorage.setItem(KEY, JSON.stringify(t));
  else localStorage.removeItem(KEY);
  subs.forEach((f) => f());
}
export const useTvTarget = () =>
  useSyncExternalStore((f) => {
    subs.add(f);
    addEventListener('storage', f); // changed in another tab
    return () => {
      subs.delete(f);
      removeEventListener('storage', f);
    };
  }, getTvTarget);
