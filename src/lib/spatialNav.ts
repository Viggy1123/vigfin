// Tiny spatial navigation so arrow keys / TV remotes move focus between cards like a TV app.
// Only active once the user presses an arrow key outside an input; mouse users are unaffected.

const SELECTOR = 'a[href], button:not([disabled]), [tabindex="0"], input, select';

function visible(el: Element) {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.bottom > -200 && r.top < innerHeight + 200;
}

function center(r: DOMRect) {
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

export function installSpatialNav() {
  document.addEventListener('keydown', (e) => {
    const dir = { ArrowLeft: 'l', ArrowRight: 'r', ArrowUp: 'u', ArrowDown: 'd' }[e.key];
    if (!dir || e.altKey || e.ctrlKey || e.metaKey) return;
    const active = document.activeElement as HTMLElement | null;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'SELECT' || active.tagName === 'TEXTAREA')) return;
    if (document.querySelector('[data-player-root]')) return; // player handles its own keys
    if (!active || active === document.body) {
      const first = document.querySelector<HTMLElement>('main ' + SELECTOR);
      if (first) {
        first.focus();
        e.preventDefault();
      }
      return;
    }
    const from = active.getBoundingClientRect();
    const c0 = center(from);
    let best: HTMLElement | null = null;
    let bestScore = Infinity;
    for (const el of document.querySelectorAll<HTMLElement>(SELECTOR)) {
      if (el === active || !visible(el)) continue;
      const r = el.getBoundingClientRect();
      const c = center(r);
      const dx = c.x - c0.x;
      const dy = c.y - c0.y;
      let primary: number, secondary: number;
      if (dir === 'r') [primary, secondary] = [dx, dy];
      else if (dir === 'l') [primary, secondary] = [-dx, dy];
      else if (dir === 'd') [primary, secondary] = [dy, dx];
      else [primary, secondary] = [-dy, dx];
      if (primary <= 4) continue;
      const score = primary + Math.abs(secondary) * (dir === 'l' || dir === 'r' ? 4 : 0.6);
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }
    if (best) {
      e.preventDefault();
      best.focus({ preventScroll: true });
      best.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    }
  });
}
