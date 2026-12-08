import { useEffect, type RefObject } from 'react';
import { hidePreview } from './hoverPreview';

/**
 * Click-and-drag horizontal scrolling for mouse users, with a short momentum glide.
 * Touch and trackpads keep native scrolling. Only scrollLeft changes, so it stays on the fast path.
 */
export function useDragScroll(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let down = false;
    let dragging = false;
    let startX = 0;
    let startLeft = 0;
    let lastX = 0;
    let lastT = 0;
    let vel = 0;
    let raf = 0;

    const stopGlide = () => cancelAnimationFrame(raf);
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      stopGlide();
      down = true;
      dragging = false;
      startX = lastX = e.clientX;
      startLeft = el.scrollLeft;
      lastT = performance.now();
      vel = 0;
    };
    const onMove = (e: PointerEvent) => {
      if (!down) return;
      const dx = e.clientX - startX;
      if (!dragging) {
        if (Math.abs(dx) < 6) return;
        dragging = true;
        el.classList.add('row__track--drag');
        el.setPointerCapture(e.pointerId);
        hidePreview();
      }
      const now = performance.now();
      const dt = Math.max(1, now - lastT);
      vel = 0.8 * ((lastX - e.clientX) / dt) + 0.2 * vel;
      lastX = e.clientX;
      lastT = now;
      el.scrollLeft = startLeft - dx;
    };
    const onUp = (e: PointerEvent) => {
      if (!down) return;
      down = false;
      if (!dragging) return;
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      // swallow the click that follows a drag so cards don't open
      const block = (ev: MouseEvent) => {
        ev.preventDefault();
        ev.stopPropagation();
      };
      el.addEventListener('click', block, { capture: true, once: true });
      setTimeout(() => el.removeEventListener('click', block, { capture: true }), 0);
      let v = performance.now() - lastT > 80 ? 0 : vel * 16; // px per frame
      const glide = () => {
        if (Math.abs(v) < 0.5) {
          el.classList.remove('row__track--drag');
          return;
        }
        el.scrollLeft += v;
        v *= 0.94;
        raf = requestAnimationFrame(glide);
      };
      raf = requestAnimationFrame(glide);
    };
    const noNativeDrag = (e: DragEvent) => e.preventDefault();
    const onWheel = () => stopGlide();

    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('dragstart', noNativeDrag);
    el.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      stopGlide();
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('dragstart', noNativeDrag);
      el.removeEventListener('wheel', onWheel);
    };
  }, [ref]);
}
