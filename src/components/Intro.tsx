import { useEffect, useState, useSyncExternalStore } from 'react';
import { setTheme, type ThemeId } from '../lib/theme';

/**
 * Branded Vig's Server intro that plays when switching themes, one original sting per theme.
 *
 * Smoothness: the overlay first paints a still, opaque frame. The theme is switched behind it
 * (the expensive restyle of the whole app happens while nothing moves), and only after the page
 * has settled do the animations start. Everything animates transform and opacity on promoted
 * layers, text is rendered at its largest size and scaled down (never up), so it stays sharp
 * and is never re-rasterized mid-animation.
 */
let playing: { theme: ThemeId; n: number } | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
export function playIntro(theme: ThemeId) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setTheme(theme);
  playing = { theme, n: (playing?.n ?? 0) + 1 };
  emit();
}
const stop = () => {
  playing = null;
  emit();
};
const LENGTH: Record<ThemeId, number> = { netflix: 3000, prime: 2700, apple: 2600, vig: 2500, disney: 3000 };
const BG: Record<ThemeId, string> = { netflix: '#000', prime: '#0f171e', apple: '#000', vig: '#0b0b0e', disney: 'radial-gradient(ellipse at 50% 120%, #1a3f8f 0%, #0a1240 45%, #040714 80%)' };

// Ribbon palette for the Netflix-style dive: reds and pinks with a little purple (Vig's accent)
const RIBBONS = Array.from({ length: 18 }, (_, i) => {
  const hues = ['#e50914', '#ff1f3d', '#b20710', '#ff4f6d', '#8b1a1a', '#ff2a2a', '#d6246e', '#7c3aed', '#ff6b4a', '#c0122b'];
  const r = (n: number) => ((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1; // stable pseudo-random
  return { c: hues[i % hues.length], x: (r(1) - 0.5) * 2, w: 0.6 + r(2) * 2.4, d: r(3) * 0.18, o: 0.55 + r(4) * 0.45 };
});

const Letters = ({ text, step, base }: { text: string; step: number; base: number }) => (
  <>
    {[...text].map((ch, i) => (
      <span key={i} className="intro__ch" style={{ animationDelay: `${base + i * step}s` }}>
        {ch === ' ' ? ' ' : ch}
      </span>
    ))}
  </>
);

export function Intro() {
  const p = useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => playing,
  );
  const [go, setGo] = useState(false);

  useEffect(() => {
    if (!p) return;
    setGo(false);
    let r1 = 0;
    let r2 = 0;
    let t1 = 0;
    let t2 = 0;
    // 1) opaque still frame is on screen  2) switch theme behind it  3) let it settle, then animate
    r1 = requestAnimationFrame(() => {
      setTheme(p.theme);
      r2 = requestAnimationFrame(() => {
        t1 = window.setTimeout(() => {
          setGo(true);
          t2 = window.setTimeout(stop, LENGTH[p.theme]);
        }, 200);
      });
    });
    const key = () => stop();
    addEventListener('keydown', key);
    return () => {
      cancelAnimationFrame(r1);
      cancelAnimationFrame(r2);
      clearTimeout(t1);
      clearTimeout(t2);
      removeEventListener('keydown', key);
    };
  }, [p]);

  if (!p) return null;
  const t = p.theme;
  return (
    <div
      key={p.n}
      className={`intro intro--${t} ${go ? 'intro--go' : ''}`}
      style={{ background: BG[t], ['--len' as string]: `${LENGTH[t]}ms` }}
      onClick={stop}
      aria-hidden
    >
      {t === 'netflix' && (
        <>
          <div className="nfi__ribbons">
            {RIBBONS.map((r, i) => (
              <i
                key={i}
                style={{
                  ['--x' as string]: `${r.x * 75}vw`,
                  width: `${r.w}vw`,
                  opacity: r.o,
                  background: `linear-gradient(90deg, transparent, ${r.c} 35%, ${r.c} 65%, transparent)`,
                  animationDelay: `${1.32 + r.d}s`,
                }}
              />
            ))}
          </div>
          <div className="nfi__word">
            <Letters text="VIG'S" step={0.07} base={0.05} />
          </div>
          <div className="nfi__flash" />
        </>
      )}
      {t === 'prime' && (
        <>
          <div className="pvi__glow" />
          <div className="pvi__lockup">
            <div className="pvi__word">
              <Letters text="Vig's Server" step={0.025} base={0.05} />
            </div>
            <div className="pvi__line" />
          </div>
        </>
      )}
      {t === 'apple' && (
        <>
          <div className="api__bloom" />
          <div className="api__word">
            <svg className="api__play" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
              <path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14Z" />
            </svg>
            <span>
              <Letters text="Vig's TV" step={0.045} base={0.25} />
            </span>
          </div>
        </>
      )}
      {t === 'disney' && (
        <div className="dsi">
          <div className="dsi__stars" />
          <div className="dsi__lockup">
            <svg className="dsi__arc" viewBox="0 0 600 200" aria-hidden>
              <defs>
                <linearGradient id="dsiArc" x1="0" x2="1">
                  <stop offset="0" stopColor="#fff" stopOpacity="0" />
                  <stop offset="0.55" stopColor="#bfe9ff" />
                  <stop offset="1" stopColor="#fff" />
                </linearGradient>
              </defs>
              <path d="M40 190 C 140 20, 460 0, 580 120" fill="none" stroke="url(#dsiArc)" strokeWidth="5" strokeLinecap="round" pathLength="1" />
            </svg>
            <span className="dsi__spark" />
            <div className="dsi__word">
              <Letters text="Vig's" step={0.05} base={1.0} />
              <span className="dsi__plus">+</span>
            </div>
          </div>
        </div>
      )}
      {t === 'vig' && (
        <div className="vgi__lockup">
          <span className="vgi__mark">
            <span className="vgi__ring" />
            <img className="vgi__icon" src="/icon.svg?v=2" alt="" />
          </span>
          <span className="vgi__word">
            <Letters text="Vig's Server" step={0.03} base={0.45} />
          </span>
        </div>
      )}
    </div>
  );
}
