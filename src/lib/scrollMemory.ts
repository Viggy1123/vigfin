import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { useLocation } from 'react-router-dom';

// Going back returns to the spot you left, down the page and along each row. Every visit of a page has its own
// history key, so a page opened again from a link still starts at the top.

const down = new Map<string, number>();
const along = new Map<string, number>();
const PATIENCE = 3000; // how long to wait for the page's content to be back

/** Mount once. */
export function useScrollMemory(onLeave: () => void) {
  const { key, pathname } = useLocation();
  const last = useRef('');
  useEffect(() => {
    history.scrollRestoration = 'manual';
  }, []);
  useLayoutEffect(() => {
    const samePage = last.current === pathname; // only the ?query changed (sort order, search words)
    last.current = pathname;
    const want = samePage ? window.scrollY : (down.get(key) ?? 0);
    let raf = 0;
    const until = performance.now() + PATIENCE;
    const giveUp = () => cancelAnimationFrame(raf);
    if (!samePage) {
      onLeave();
      window.scrollTo(0, 0);
      const step = () => {
        const room = document.documentElement.scrollHeight - innerHeight;
        if (room >= want || performance.now() > until) return window.scrollTo(0, want);
        raf = requestAnimationFrame(step);
      };
      // Not right now: a grid that is just appearing first scrolls to where the page was when it was drawn.
      if (want) raf = requestAnimationFrame(step);
    }
    const save = () => down.set(key, window.scrollY);
    const byHand = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
    byHand.forEach((e) => addEventListener(e, giveUp, { passive: true }));
    addEventListener('scroll', save, { passive: true });
    down.set(key, want);
    return () => {
      giveUp();
      byHand.forEach((e) => removeEventListener(e, giveUp));
      removeEventListener('scroll', save);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, pathname]);
}

/** Same for a row that scrolls sideways. `ready` turns true once its cards are there. */
export function useRowMemory(ref: RefObject<HTMLElement | null>, name: string, ready: boolean) {
  const id = useRef(`${(history.state as { key?: string } | null)?.key ?? 'default'} ${name}`).current;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !ready) return;
    const want = along.get(id);
    if (want) el.scrollLeft = want;
    return () => {
      along.set(id, el.scrollLeft);
    };
  }, [ref, id, ready]);
}
