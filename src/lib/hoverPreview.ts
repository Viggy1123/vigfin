import { useSyncExternalStore } from 'react';
import type { Item } from '../api/jellyfin';
import { canHover, trailersOn } from './trailers';

// One shared hover preview (Netflix/Prime style "mini modal"). Cards only report enter/leave;
// a single fixed element renders above everything, so nothing is clipped by rows and long lists stay cheap.
export interface Preview {
  item: Item;
  rect: DOMRect;
  /** the row the card lives in, so a drag can start on the preview */
  track?: HTMLElement | null;
  context?: 'resume';
  /** themes without the pop-up play the trailer in the card itself: this is its picture */
  inline?: HTMLElement;
}
let state: Preview | null = null;
let timer = 0;
let hideTimer = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function previewEnter(item: Item, el: HTMLElement, context?: 'resume') {
  if (!canHover) return;
  const t = document.documentElement.dataset.theme;
  window.clearTimeout(timer);
  window.clearTimeout(hideTimer);
  if (t !== 'netflix' && t !== 'prime') {
    if (state?.inline === el) return; // back from the trailer's sound button
    if (state) hidePreview();
    // posters are the wrong shape for a trailer
    if (!trailersOn() || el.offsetWidth < el.offsetHeight) return;
    timer = window.setTimeout(() => {
      state = { item, rect: el.getBoundingClientRect(), inline: el };
      emit();
    }, 900);
    return;
  }
  const delay = state ? 120 : t === 'netflix' ? 450 : 350;
  timer = window.setTimeout(() => {
    state = { item, rect: el.getBoundingClientRect(), context, track: el.closest<HTMLElement>('.row__track') };
    emit();
  }, delay);
}
export function previewLeave() {
  window.clearTimeout(timer);
  window.clearTimeout(hideTimer);
  hideTimer = window.setTimeout(hidePreview, 80);
}
export function previewKeep() {
  window.clearTimeout(hideTimer);
}
export function hidePreview() {
  window.clearTimeout(timer);
  if (!state) return;
  state = null;
  emit();
}
export function usePreview() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => state,
  );
}
if (typeof window !== 'undefined') addEventListener('scroll', () => state && hidePreview(), { passive: true, capture: true });
