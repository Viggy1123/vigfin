import { lazy, Suspense, useEffect, useState, type ComponentProps } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, landscapeArt, runtime, yearRange, TICKS_PER_SEC, type Item, type UserData } from '../api/jellyfin';
import { hidePreview, previewKeep, previewLeave, usePreview } from '../lib/hoverPreview';
import { openItemMenu } from '../lib/itemMenu';
import { beginDrag } from '../lib/dragScroll';
import { refreshUserData } from '../lib/refresh';
import { showMessage } from '../lib/remote';
import { useTheme } from '../lib/theme';
import { useTrailersOn } from '../lib/trailers';
import { BCheck, IStar } from './Icons';
import { Logo } from './Logo';

// a trailer is an extra: when it can't load, the picture is all there is
const LazyTrailer = lazy(() => import('./Trailer').catch(() => ({ default: () => null })));
const Trailer = ({ item, over }: ComponentProps<typeof LazyTrailer>) => (
  <Suspense fallback={null}>
    <LazyTrailer item={item} over={over} />
  </Suspense>
);

const Circle = ({ children, title, onClick, solid }: { children: React.ReactNode; title: string; onClick: () => void; solid?: boolean }) => (
  <button className={`hp__circle ${solid ? 'hp__circle--solid' : ''}`} title={title} aria-label={title} onClick={onClick}>
    {children}
  </button>
);
const svg = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

// to React the trailer is not inside the card it is drawn in, so going onto its button looks like leaving the card
const overButton = { onMouseEnter: previewKeep, onMouseLeave: previewLeave };

export function HoverPreview() {
  const p = usePreview();
  const theme = useTheme();
  const { pathname } = useLocation();
  useEffect(hidePreview, [pathname]); // a card that is gone never reports the mouse leaving
  if (p?.inline) return createPortal(<Trailer key={p.item.Id} item={p.item} over={overButton} />, p.inline);
  if (!p || (theme !== 'netflix' && theme !== 'prime')) return null;
  return <PreviewBody key={p.item.Id} item={p.item} rect={p.rect} track={p.track} prime={theme === 'prime'} />;
}

function PreviewBody({ item, rect, track, prime }: { item: Item; rect: DOMRect; track?: HTMLElement | null; prime: boolean }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [ud, setUd] = useState<UserData>(item.UserData ?? {});
  const [shown, setShown] = useState(false);
  // the trailer starts once the pop-up has settled and the mouse is still there
  const trailers = useTrailersOn();
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setSettled(true), 700);
    return () => window.clearTimeout(t);
  }, []);
  useEffect(() => {
    const r = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(r);
  }, []);

  const scale = prime ? 1.32 : 1.5;
  const w = Math.max(rect.width * scale, 300);
  const artH = (w * 9) / 16;
  const left = Math.max(12, Math.min(rect.left + rect.width / 2 - w / 2, innerWidth - w - 12));
  const top = Math.max(8, rect.top + rect.height / 2 - artH / 2);
  const originX = rect.left + rect.width / 2 - left;
  const art = landscapeArt(item, 640);
  const playable = item.Type === 'Movie' || item.Type === 'Episode';
  const pos = ud.PlaybackPositionTicks;
  const go = () => {
    hidePreview();
    nav(`/item/${item.Type === 'Episode' && item.SeriesId ? item.SeriesId : item.Id}`);
  };
  const play = () => {
    hidePreview();
    if (playable) nav(`/play/${item.Id}${pos ? `?t=${pos}` : ''}`);
    else nav(`/item/${item.Id}`);
  };
  const toggle = (fn: () => Promise<UserData>) => () =>
    fn().then(
      (r) => {
        setUd((u) => ({ ...u, ...r }));
        refreshUserData(qc);
      },
      () => showMessage(undefined, "That couldn't be saved. Try again in a moment.", 4000),
    );
  const length = item.Type === 'Series' ? (item.ChildCount ? `${item.ChildCount} Season${item.ChildCount > 1 ? 's' : ''}` : '') : runtime(item.RunTimeTicks);
  const genres = (item.Genres ?? []).slice(0, 3);
  const title = item.Type === 'Episode' ? item.SeriesName : item.Name;
  const pct = ud.PlayedPercentage;

  return (
    <div
      className={`hp ${prime ? 'hp--prime' : 'hp--netflix'} ${shown ? 'hp--in' : ''}`}
      style={{ left, top, width: w, transformOrigin: `${originX}px ${artH / 2}px`, ['--hp-from' as string]: String(1 / scale) }}
      onMouseEnter={previewKeep}
      onMouseLeave={previewLeave}
      onPointerDown={(e) => {
        // drag sideways on the preview scrolls the row underneath it
        if (track && !(e.target as HTMLElement).closest('button')) beginDrag(track, e);
      }}
      onDragStart={(e) => e.preventDefault()}
    >
      <div className="hp__art" onClick={play} role="button" title={playable ? "Play" : "Open"}>
        {art.src && <img src={art.src} alt="" decoding="async" />}
        <Logo className="card__logo" src={art.logo}>{!!art.src && !/\/Images\/Thumb/.test(art.src) && <span className="card__titleart">{title}</span>}</Logo>
        {trailers && settled && <Trailer item={item} />}
        {!!pct && !ud.Played && (
          <div className="progress">
            <div style={{ transform: `scaleX(${pct / 100})` }} />
          </div>
        )}
      </div>
      <div className="hp__body">
        {prime && <div className="hp__title">{title}</div>}
        <div className="hp__buttons">
          <Circle title={pos ? 'Resume' : 'Play'} onClick={play} solid>
            <svg {...svg} fill="currentColor" stroke="none">
              <path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14Z" />
            </svg>
          </Circle>
          {prime && <span className="hp__playlabel">{pos ? `Resume, ${Math.max(1, Math.round(((item.RunTimeTicks ?? 0) - pos) / TICKS_PER_SEC / 60))}m left` : 'Play'}</span>}
          <Circle title={ud.Likes ? 'Remove from list' : 'Add to list'} onClick={toggle(() => api.setLiked(item.Id, !ud.Likes))}>
            {ud.Likes ? <svg {...svg}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg> : <svg {...svg}><path d="M12 5v14M5 12h14" /></svg>}
          </Circle>
          {!prime && (
            <Circle title={ud.IsFavorite ? 'Unfavorite' : 'Favorite'} onClick={toggle(() => api.setFavorite(item.Id, !ud.IsFavorite))}>
              <svg {...svg} fill={ud.IsFavorite ? 'currentColor' : 'none'}>
                <path d="M7 11v9H4v-9h3Zm0 0 4-8a2.5 2.5 0 0 1 2.5 2.5V9h5.2a2 2 0 0 1 2 2.3l-1.2 7a2 2 0 0 1-2 1.7H7" />
              </svg>
            </Circle>
          )}
          <span className="hp__spacer" />
          <Circle
            title="More"
            onClick={() => {
              const r = rect;
              hidePreview();
              openItemMenu({ item: { ...item, UserData: ud }, x: r.left, y: r.top });
            }}
          >
            <svg {...svg}><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></svg>
          </Circle>
          <Circle title="Details" onClick={go}>
            <svg {...svg}><path d="m6 9 6 6 6-6" /></svg>
          </Circle>
        </div>
        <div className="hp__meta">
          {item.CommunityRating ? (
            <span className="hp__score">
              {prime ? (
                <>
                  <IStar /> {item.CommunityRating.toFixed(1)}
                </>
              ) : (
                `${Math.round(item.CommunityRating * 10)}% Rating`
              )}
            </span>
          ) : null}
          {item.OfficialRating && <span className="hp__mpaa">{item.OfficialRating}</span>}
          {length && <span>{length}</span>}
          {yearRange(item) && <span>{yearRange(item)}</span>}
          {ud.Played && <span className="hp__watched">Watched</span>}
        </div>
        {prime && <div className="hp__included"><BCheck /> In your library</div>}
        {prime && item.Overview && <p className="hp__overview">{item.Overview}</p>}
        {!prime && !!genres.length && (
          <div className="hp__genres">
            {genres.map((g, i) => (
              <span key={g}>
                {i > 0 && <i>•</i>}
                {g}
              </span>
            ))}
          </div>
        )}
        {item.Type === 'Episode' && <div className="hp__ep">{`S${item.ParentIndexNumber}:E${item.IndexNumber} ${item.Name}`}</div>}
      </div>
    </div>
  );
}
