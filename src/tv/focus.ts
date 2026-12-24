import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/*
 * Focus movement for a TV remote.
 *
 * The screen is a stack of rows ([data-row]). Left/right moves inside a row, up/down goes to the next row.
 * An open menu ([data-modal]) traps focus. Scrolling is done with transforms only, so it stays smooth on
 * slow TV processors:
 *   [data-track]  inside a row: slides sideways to keep the focused card visible
 *   [data-scroll] around rows: slides up and down ("top" pins the focused row to the top, "center" centers it)
 */

const FOCUSABLE = 'button:not([disabled]), [data-focus]';
const lastInRow = new WeakMap<Element, HTMLElement>();

const scope = (): ParentNode => {
  const m = document.querySelectorAll('[data-modal]');
  return m.length ? m[m.length - 1] : document;
};
const items = (row: Element) => Array.from(row.querySelectorAll<HTMLElement>(FOCUSABLE));
const rows = () => Array.from(scope().querySelectorAll<HTMLElement>('[data-row]')).filter((r) => r.querySelector(FOCUSABLE));

function offsetIn(el: HTMLElement, box: HTMLElement, side: 'offsetTop' | 'offsetLeft') {
  let n = 0;
  for (let e: HTMLElement | null = el; e && e !== box; e = e.offsetParent as HTMLElement | null) n += e[side];
  return n;
}

function reveal(el: HTMLElement) {
  const row = el.closest<HTMLElement>('[data-row]');
  const track = el.closest<HTMLElement>('[data-track]');
  if (track) {
    const view = track.parentElement!.clientWidth;
    const lead = view * 0.28; // keep a bit of what came before in view
    const x = Math.max(0, Math.min(offsetIn(el, track, 'offsetLeft') - lead, track.scrollWidth - view));
    track.style.transform = `translate3d(${-x}px,0,0)`;
  }
  const box = el.closest<HTMLElement>('[data-scroll]');
  let covered = false;
  if (box && row) {
    const view = box.parentElement!.clientHeight;
    const y = offsetIn(row, box, 'offsetTop');
    const t = box.dataset.scroll === 'top' ? y : Math.max(0, Math.min(y - (view - row.offsetHeight) / 2, box.scrollHeight - view));
    box.style.transform = `translate3d(0,${-t}px,0)`;
    covered = t > 0 && box.parentElement!.classList.contains('view--full');
  }
  // full-height pages scroll under the top menu, so it steps aside
  document.documentElement.classList.toggle('nav-away', covered);
}

let currentKey = '';
/** location key -> data-fid of what was focused there, so Back returns to the same card. */
const saved = new Map<string, string>();
export const savedFid = () => saved.get(currentKey);

export function focusEl(el: HTMLElement) {
  el.focus({ preventScroll: true });
  const row = el.closest('[data-row]');
  if (row) lastInRow.set(row, el);
  if (el.dataset.fid && !el.closest('[data-modal]')) saved.set(currentKey, el.dataset.fid);
  reveal(el);
}

/** After something above changed size: slides the page so the focused card is where it was. */
export function settle() {
  const el = document.activeElement as HTMLElement | null;
  if (el?.closest('[data-scroll]')) reveal(el);
}

const byFid = (fid: string) => items(document.body).find((e) => e.dataset.fid === fid);

function defaultFocus(): HTMLElement | null {
  const s = scope();
  if (s === document) {
    const fid = savedFid();
    const back = fid && byFid(fid);
    if (back) return back;
  }
  return (
    s.querySelector<HTMLElement>('[data-autofocus]') ??
    (s === document ? document.querySelector<HTMLElement>('main [data-row] button') : null) ??
    s.querySelector<HTMLElement>(FOCUSABLE)
  );
}

/** Puts focus somewhere sensible if nothing in the current scope has it. True when it had to. */
export function ensureFocus() {
  const a = document.activeElement;
  if (a && a !== document.body && (scope() as Node).contains(a) && a.matches(FOCUSABLE)) return false;
  const el = defaultFocus();
  if (el) focusEl(el);
  return true;
}

export function move(dir: 'left' | 'right' | 'up' | 'down') {
  if (ensureFocus()) return;
  const el = document.activeElement as HTMLElement;
  const row = el.closest<HTMLElement>('[data-row]');
  if (!row) return;
  if (dir === 'left' || dir === 'right') {
    const list = items(row);
    const n = list[list.indexOf(el) + (dir === 'right' ? 1 : -1)];
    if (n) focusEl(n);
    return;
  }
  const all = rows();
  const target = all[all.indexOf(row) + (dir === 'down' ? 1 : -1)];
  if (!target) return;
  const list = items(target);
  const last = lastInRow.get(target);
  // card rows remember where you were; the nav (and a fresh episode list) starts at the current one
  if (last && target.hasAttribute('data-remember') && list.includes(last)) return focusEl(last);
  const marked = target.querySelector<HTMLElement>('[data-current]');
  if (marked) return focusEl(marked);
  const r = el.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const dist = (e: HTMLElement) => {
    const b = e.getBoundingClientRect();
    return x < b.left ? b.left - x : x > b.right ? x - b.right : 0;
  };
  focusEl(list.reduce((a, b) => (dist(b) < dist(a) ? b : a)));
}

/** Tracks which page we are on. Mount once. */
export function useFocusMemory() {
  const { key, pathname } = useLocation();
  currentKey = `${key}${pathname}`;
}

/** Focus the page's starting point (or where you left off) once its content is there. */
export function useAutoFocus(ready: unknown = true) {
  useEffect(() => {
    if (!ready) return;
    const el = defaultFocus();
    if (el) focusEl(el);
  }, [ready]);
}
