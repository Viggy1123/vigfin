import { useEffect, useRef, useState } from 'react';
import { setTheme, THEMES, useTheme } from '../lib/theme';
import { playIntro } from './Intro';

export function ThemePicker() {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const cur = THEMES.find((t) => t.id === theme)!;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  return (
    <div className="theme" ref={ref}>
      <button className="theme__btn" onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open} title="Theme">
        <span className="theme__swatch" style={{ background: cur.swatch }} />
        <span className="theme__label">{cur.label.replace(' (default)', '')}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div className="theme__menu" role="listbox">
          <div className="theme__head">Theme</div>
          {THEMES.map((t) => (
            <button
              key={t.id}
              role="option"
              aria-selected={t.id === theme}
              className={`theme__opt ${t.id === theme ? 'on' : ''}`}
              onClick={() => {
                if (t.id !== theme) {
                  playIntro(t.id);
                  setTheme(t.id);
                }
                setOpen(false);
              }}
            >
              <span className="theme__swatch" style={{ background: t.swatch }} />
              {t.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
