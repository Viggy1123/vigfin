import { useEffect, useSyncExternalStore } from 'react';
import type { ThemeId } from '../lib/theme';

/**
 * Short branded intro that plays after switching themes. Each one is an original Vig's Server
 * sting in the spirit of that service. Everything animates with transform and opacity only,
 * it can be skipped with a click or key press, and it is skipped for reduced-motion users.
 */
let playing: { theme: ThemeId; n: number } | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
export function playIntro(theme: ThemeId) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  playing = { theme, n: (playing?.n ?? 0) + 1 };
  emit();
}
const stop = () => {
  playing = null;
  emit();
};
const LENGTH: Record<ThemeId, number> = { netflix: 2600, prime: 2400, apple: 2300, vig: 2200 };
const STREAKS = ['#e50914', '#ff3d6e', '#b20710', '#ff7a45', '#8b5cf6', '#e50914', '#ff2a3d', '#c2185b', '#ff5c8a', '#e50914', '#7c3aed', '#ff4d4d'];

export function Intro() {
  const p = useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => playing,
  );
  useEffect(() => {
    if (!p) return;
    const t = setTimeout(stop, LENGTH[p.theme]);
    const key = () => stop();
    addEventListener('keydown', key);
    return () => {
      clearTimeout(t);
      removeEventListener('keydown', key);
    };
  }, [p]);
  if (!p) return null;
  return (
    <div key={p.n} className={`intro intro--${p.theme}`} style={{ ['--len' as string]: `${LENGTH[p.theme]}ms` }} onClick={stop} aria-hidden>
      {p.theme === 'netflix' && (
        <div className="intro__stage">
          <div className="intro__streaks">
            {STREAKS.map((c, i) => (
              <i key={i} style={{ background: `linear-gradient(180deg, transparent, ${c} 30%, ${c} 70%, transparent)`, left: `${(i / STREAKS.length) * 100}%`, animationDelay: `${1.05 + (i % 4) * 0.04}s` }} />
            ))}
          </div>
          <div className="intro__word">VIG'S</div>
        </div>
      )}
      {p.theme === 'prime' && (
        <div className="intro__stage">
          <div className="intro__glow" />
          <div className="intro__word">vig's server</div>
          <div className="intro__line" />
          <div className="intro__sub">video</div>
        </div>
      )}
      {p.theme === 'apple' && (
        <div className="intro__stage">
          <div className="intro__word">
            <svg viewBox="0 0 24 24" width="0.9em" height="0.9em" fill="currentColor" aria-hidden>
              <path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14Z" />
            </svg>
            Vig's TV
          </div>
          <div className="intro__shine" />
        </div>
      )}
      {p.theme === 'vig' && (
        <div className="intro__stage">
          <span className="intro__mark">
            <span className="intro__ring" />
            <img className="intro__icon" src="/icon.svg" alt="" />
          </span>
          <div className="intro__word">Vig's Server</div>
        </div>
      )}
    </div>
  );
}
