import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { episodeLabel, landscapeArt, posterImage, yearRange, type Item } from '../api/jellyfin';
import { MediaStatus, titleOf, tmdbImg, yearOf, type SeerrResult } from '../api/seerr';
import { BCheck, ICheck } from '../components/Icons';
import { focusEl, savedFid, settle, useAutoFocus } from './focus';
import { useKeys } from './keys';

export const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export const Spinner = () => <div className="spin" />;

export function Pic({ src, className = '', name }: { src?: string; className?: string; /** shown when there is no picture */ name?: string }) {
  const [state, setState] = useState<'' | 'in' | 'bad'>('');
  useEffect(() => setState(''), [src]);
  if (!src || state === 'bad') return name ? <span className="card__noart">{name}</span> : null;
  return <img key={src} src={src} alt="" decoding="async" className={`pic ${state} ${className}`} onLoad={() => setState('in')} onError={() => setState('bad')} />;
}

/** Full-screen art: the last picture stays until the next one is ready, so it never flashes to black in between. */
export function Backdrop({ src, className }: { src?: string; className: string }) {
  const [under, setUnder] = useState<string>();
  const [ready, setReady] = useState<string>();
  if (!src) return null;
  return (
    <>
      {under && under !== src && <img src={under} alt="" className={`pic in ${className}`} />}
      <img
        key={src}
        src={src}
        alt=""
        decoding="async"
        className={`pic ${ready === src ? 'in' : ''} ${className}`}
        onLoad={() => setReady(src)}
        onError={() => setUnder(undefined)}
        onTransitionEnd={() => setUnder(src)}
      />
    </>
  );
}

/** Title artwork, or the title itself when there is none or it doesn't load. */
export function Logo({ src, className, children }: { src?: string; className: string; children?: ReactNode }) {
  const [bad, setBad] = useState<string>();
  if (!src || bad === src) return <>{children}</>;
  return <img className={className} src={src} alt="" onError={() => setBad(src)} />;
}

/** What the big picture at the top of Home shows for the focused card. */
export interface Focused {
  item?: Item;
  seerr?: SeerrResult;
}

export const ItemCard = memo(function ItemCard({ it, kind, fid, first, onFocus }: { it: Item; kind: 'land' | 'poster'; fid: string; /** where a page starts */ first?: boolean; onFocus?: (f: Focused) => void }) {
  const nav = useNavigate();
  const land = kind === 'land';
  const art = land ? landscapeArt(it, 480) : { src: posterImage(it, 340), logo: undefined };
  const ep = it.Type === 'Episode';
  const u = it.UserData;
  const to = it.Type === 'BoxSet' ? `/collection/${it.Id}` : `/item/${it.Id}`;
  return (
    <button className={`card card--${kind}`} data-fid={fid} data-autofocus={first ? '' : undefined} onClick={() => nav(to)} onFocus={() => onFocus?.({ item: it })}>
      <span className="card__art">
        <Pic src={art.src} name={ep ? (it.SeriesName ?? it.Name) : it.Name} />
        <Logo className="card__logo" src={art.logo} />
        {u?.Played ? <i className="tick"><BCheck /></i> : u?.UnplayedItemCount ? <i className="count">{u.UnplayedItemCount > 99 ? '99+' : u.UnplayedItemCount}</i> : null}
        {!u?.Played && !!u?.PlayedPercentage && (
          <span className="bar">
            <span style={{ transform: `scaleX(${Math.min(100, u.PlayedPercentage) / 100})` }} />
          </span>
        )}
      </span>
      <span className="card__t">{ep ? (it.SeriesName ?? it.Name) : it.Name}</span>
      <span className="card__s">{ep ? `${episodeLabel(it)} · ${it.Name}` : yearRange(it)}</span>
    </button>
  );
});

export const RequestableCard = memo(function RequestableCard({ r, fid, onFocus }: { r: SeerrResult; fid: string; onFocus?: (f: Focused) => void }) {
  const nav = useNavigate();
  const s = r.mediaInfo?.status;
  const have = s === MediaStatus.AVAILABLE || s === MediaStatus.PARTIALLY_AVAILABLE;
  const asked = s === MediaStatus.PENDING || s === MediaStatus.PROCESSING;
  return (
    <button className="card card--poster" data-fid={fid} onClick={() => nav(`/discover/${r.mediaType}/${r.id}`)} onFocus={() => onFocus?.({ seerr: r })}>
      <span className="card__art">
        <Pic src={tmdbImg(r.posterPath, 'w342')} name={titleOf(r)} />
        {have ? <i className="tick"><BCheck /></i> : asked ? <i className="count">Requested</i> : null}
      </span>
      <span className="card__t">{titleOf(r)}</span>
      <span className="card__s">{yearOf(r)}</span>
    </button>
  );
});

/** Horizontal row of cards. The cards are only created when the row is about to come on screen. */
export function Row({ id, title, kind, loading, children }: { id: string; title: string; kind: 'land' | 'poster'; loading?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const [near, setNear] = useState(() => !!savedFid()?.startsWith(`${id}:`));
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setNear(true), { rootMargin: '1200px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  // a row above the focused one gets a little taller when its cards come
  useLayoutEffect(settle, [near, loading]);
  // focus landed on the placeholder: hand it to the first real card
  const handOver = useRef(false);
  useEffect(() => {
    const first = handOver.current && ref.current?.querySelector<HTMLElement>('button');
    handOver.current = false;
    if (first) focusEl(first);
  }, [near]);
  return (
    <section className={`row row--${kind}`} data-row data-remember ref={ref}>
      <h2>{title}</h2>
      <div className="track" data-track>
        {loading || !near ? Array.from({ length: loading ? 7 : 1 }, (_, i) => <span key={i} className={`card card--${kind} card--empty`}><span className="card__art" /></span>) : children}
        {/* keeps an unloaded row reachable, so holding Down never gets stuck */}
        {!near && !loading && <button className="ghost" onFocus={() => ((handOver.current = true), setNear(true))} />}
      </div>
    </section>
  );
}

export interface GridSource<T> {
  items: T[];
  total: number;
  more?: () => void;
}
const COLS = 7;
const ROW_REM = 21.6;
/** Poster grid of any size: only the rows around the focused one exist. */
export function Grid<T>({ src, render }: { src: GridSource<T>; render: (t: T, i: number) => ReactNode }) {
  const start = Number(savedFid()?.match(/^grid:(\d+)$/)?.[1] ?? 0);
  const [at, setAt] = useState(Math.floor(start / COLS));
  const count = Math.ceil(src.items.length / COLS);
  const from = Math.max(0, at - 2);
  const to = Math.min(count, at + 5);
  useEffect(() => {
    if (to * COLS + COLS * 4 > src.items.length && src.items.length < src.total) src.more?.();
  }, [to, src]);
  return (
    <div className="grid" style={{ height: `${Math.ceil(src.total / COLS) * ROW_REM}rem` }}>
      {Array.from({ length: Math.max(0, to - from) }, (_, k) => {
        const r = from + k;
        return (
          <div key={r} className="grid__row" data-row style={{ top: `${r * ROW_REM}rem` }} onFocus={() => setAt(r)}>
            {src.items.slice(r * COLS, (r + 1) * COLS).map((t, c) => render(t, r * COLS + c))}
          </div>
        );
      })}
    </div>
  );
}

export interface MenuOption {
  label: string;
  on?: boolean;
  pick: () => void;
}
/** List that opens over the page. Back closes it and returns focus to where it was. */
export function Menu({ title, options, onClose, children }: { title: string; options: MenuOption[]; onClose: () => void; children?: ReactNode }) {
  const from = useRef(document.activeElement as HTMLElement | null);
  useAutoFocus();
  useEffect(
    () => () => {
      const el = from.current;
      if (el && document.contains(el)) focusEl(el);
    },
    [],
  );
  useKeys((a) => {
    if (a !== 'back') return false;
    onClose();
    return true;
  });
  const sel = Math.max(0, options.findIndex((o) => o.on));
  return (
    <div className="menu" data-modal>
      <div className="menu__box">
        <h2>{title}</h2>
        {children}
        <div className="menu__view">
          <div data-scroll="center" className="scroller">
            {options.map((o, i) => (
              <div data-row key={i}>
                <button className={`opt ${o.on ? 'opt--on' : ''}`} data-autofocus={i === sel ? '' : undefined} onClick={o.pick}>
                  <span>{o.label}</span>
                  {o.on && <ICheck />}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

const LOWER = ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const SYMBOLS = ['1234567890', '!@#$%^&*()', '-_=+[]{};:', '\'"\\|,.<>/?`~'];
/**
 * On-screen keyboard. TV web views disagree about when their own keyboard opens (some never do), so Vigfin
 * brings one. A real keyboard also works.
 */
export function Keyboard({ value, onChange, onDone, doneLabel, secure }: { value: string; onChange: (v: string) => void; onDone?: () => void; doneLabel?: string; secure?: boolean }) {
  const [mode, setMode] = useState<'abc' | 'ABC' | 'sym'>('abc');
  const val = useRef(value);
  val.current = value;
  useKeys((_a, e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    // Backspace shares a code path with Back: use it to erase while there is something to erase
    if (e.keyCode === 8 && val.current) {
      onChange(val.current.slice(0, -1));
      return true;
    }
    if (e.key && e.key.length === 1 && e.keyCode < 400) {
      onChange(val.current + e.key);
      return true;
    }
    return false;
  });
  const lines = mode === 'sym' ? SYMBOLS : mode === 'ABC' ? LOWER.map((l) => l.toUpperCase()) : LOWER;
  return (
    <div className="kb">
      {lines.map((l, i) => (
        <div className="kb__line" data-row key={i}>
          {[...l].map((c, j) => (
            <button key={j} className="key" data-autofocus={i === 1 && j === 0 ? '' : undefined} onClick={() => onChange(value + c)}>
              {c}
            </button>
          ))}
        </div>
      ))}
      <div className="kb__line" data-row>
        {secure && (
          <button className="key key--w" onClick={() => setMode(mode === 'ABC' ? 'abc' : 'ABC')}>
            {mode === 'ABC' ? 'abc' : 'ABC'}
          </button>
        )}
        {secure && (
          <button className="key key--w" onClick={() => setMode(mode === 'sym' ? 'abc' : 'sym')}>
            {mode === 'sym' ? 'abc' : '!#$'}
          </button>
        )}
        <button className="key key--space" onClick={() => onChange(`${value} `)}>
          space
        </button>
        <button className="key key--w" onClick={() => onChange(value.slice(0, -1))}>
          delete
        </button>
        {onDone && (
          <button className="key key--w key--go" onClick={onDone}>
            {doneLabel ?? 'Done'}
          </button>
        )}
      </div>
    </div>
  );
}
