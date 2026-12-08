import { useSyncExternalStore } from 'react';
import type { Item } from '../api/jellyfin';

// One shared menu for every card: cards only render a tiny button, so long lists stay cheap.
export interface MenuState {
  item: Item;
  x: number;
  y: number;
  context?: 'resume';
}
let state: MenuState | null = null;
const subs = new Set<() => void>();
export function openItemMenu(s: MenuState) {
  state = s;
  subs.forEach((f) => f());
}
export function closeItemMenu() {
  state = null;
  subs.forEach((f) => f());
}
export function useItemMenu() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => state,
  );
}
