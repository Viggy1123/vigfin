import { useEffect, type RefObject } from 'react';
import { hidePreview } from './hoverPreview';

/**
 * Click-and-drag horizontal scrolling for mouse users, with a short momentum glide.
 * Touch and trackpads keep native scrolling. Only scrollLeft changes, so it stays on the fast path.
 * Move/up are tracked on window, so a drag can also start on something floating above the row
 * (the Netflix/Prime hover preview) via beginDrag().
 */
const glides = new WeakMap<HTMLElement, number>();

export function beginDrag(el: HTMLElement, e: { clientX: number; button: number; pointerType: string }) {
  if (e.pointerType !== 'mouse' || e.button !== 0) return;
  cancelAnimationFrame(glides.get(el) ?? 0);
  let dragging = false;
  const startX = e.clientX;
  const startLeft = el.scrollLeft;
  let lastX = e.clientX;
  let lastT = performance.now();
  let vel = 0;

  const move = (ev: PointerEvent) => {
    const dx = ev.clientX - startX;
    if (!dragging) {
      if (Math.abs(dx) < 6) return;
      dragging = true;
      el.classList.add('row__track--drag');
      document.documentElement.classList.add('dragging');
      hidePreview();
    }
    const now = performance.now();
    vel = 0.8 * ((lastX - ev.clientX) / Math.max(1, now - lastT)) + 0.2 * vel;
    lastX = ev.clientX;
    lastT = now;
    el.scrollLeft = startLeft - dx;
  };
  const up = () => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', up);
    if (!dragging) return;
    document.documentElement.classList.remove('dragging');
    // swallow the click that follows a drag so cards don't open
    const block = (ev: MouseEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
    };
    addEventListener('click', block, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', block, { capture: true }), 0);
    let v = performance.now() - lastT > 80 ? 0 : vel * 16;
    const glide = () => {
      if (Math.abs(v) < 0.5) {
        el.classList.remove('row__track--drag');
        return;
      }
      el.scrollLeft += v;
      v *= 0.94;
      glides.set(el, requestAnimationFrame(glide));
    };
    glides.set(el, requestAnimationFrame(glide));
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
}

export function useDragScroll(ref: RefObject<HTMLElement | null>, remountKey?: unknown) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const down = (e: PointerEvent) => {
      // a click on a trailer's sound button with a slightly moving hand is not a drag, which would close the trailer
      if (!(e.target as HTMLElement).closest('.trailer__sound')) beginDrag(el, e);
    };
    const noNativeDrag = (e: DragEvent) => e.preventDefault();
    const stop = () => cancelAnimationFrame(glides.get(el) ?? 0);
    el.addEventListener('pointerdown', down);
    el.addEventListener('dragstart', noNativeDrag);
    el.addEventListener('wheel', stop, { passive: true });
    return () => {
      stop();
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('dragstart', noNativeDrag);
      el.removeEventListener('wheel', stop);
    };
  }, [ref, remountKey]);
}
