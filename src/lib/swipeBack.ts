import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * Swipe right to go back (touch screens). The page follows the finger and slides away when let go
 * far or fast enough, like iOS / TikTok. Anywhere on the page works, except on things that scroll
 * or drag sideways themselves (rows, sliders, the seek bar); in the player only the left edge does,
 * so scrubbing and double-tap seeking stay untouched.
 */
const EDGE = 32;
const NO_SWIPE = '.letters, .mediabar, .row__track, .holtiles, .aptray__row, .seek__bar, .volume__bar, input, textarea, select, [role="slider"], .pmenu, .ppanel, .sp, .im, .umenu, .eplist';

export function useSwipeBack() {
  const nav = useNavigate();
  useEffect(() => {
    if (!matchMedia('(pointer: coarse)').matches) return;
    const root = document.getElementById('root')!;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastT = 0;
    let vx = 0;
    let mode: 'idle' | 'maybe' | 'swipe' | 'off' = 'idle';

    // never from Home (the start of the app), and only when there is an in-app page to return to
    const canGoBack = () => location.pathname !== '/' && ((history.state as { idx?: number } | null)?.idx ?? 0) > 0;
    const set = (x: number, anim = false) => {
      root.style.transition = anim ? 'transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none';
      root.style.transform = x ? `translate3d(${x}px,0,0)` : '';
      root.style.boxShadow = x ? '-12px 0 30px #000a' : '';
    };

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || !canGoBack()) return (mode = 'off');
      const t = e.touches[0];
      const target = e.target as Element;
      const inPlayer = location.pathname.startsWith('/play/');
      if ((inPlayer && t.clientX > EDGE) || (!inPlayer && t.clientX > EDGE && target.closest(NO_SWIPE))) return (mode = 'off');
      startX = lastX = t.clientX;
      startY = t.clientY;
      lastT = e.timeStamp;
      vx = 0;
      mode = 'maybe';
    };
    const onMove = (e: TouchEvent) => {
      if (mode === 'off' || mode === 'idle') return;
      const t = e.touches[0];
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;
      if (mode === 'maybe') {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        // only a clearly sideways, rightward move becomes a back swipe; anything else is a scroll
        if (dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.4) mode = 'swipe';
        else return (mode = 'off');
      }
      if (e.cancelable) e.preventDefault();
      const dt = Math.max(1, e.timeStamp - lastT);
      vx = (t.clientX - lastX) / dt;
      lastX = t.clientX;
      lastT = e.timeStamp;
      set(Math.max(0, dx));
    };
    const onEnd = () => {
      if (mode !== 'swipe') return (mode = 'idle');
      mode = 'idle';
      const dx = lastX - startX;
      const w = window.innerWidth;
      if (dx > w * 0.33 || (vx > 0.5 && dx > 40)) {
        set(w, true);
        window.setTimeout(() => {
          nav(-1);
          // new page appears in place
          requestAnimationFrame(() => set(0));
        }, 200);
      } else set(0, true);
    };

    addEventListener('touchstart', onStart, { passive: true });
    addEventListener('touchmove', onMove, { passive: false });
    addEventListener('touchend', onEnd);
    addEventListener('touchcancel', onEnd);
    return () => {
      removeEventListener('touchstart', onStart);
      removeEventListener('touchmove', onMove);
      removeEventListener('touchend', onEnd);
      removeEventListener('touchcancel', onEnd);
      set(0);
    };
  }, [nav]);
}
