import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, backdropImage, logoImage, runtime, yearRange, type Item } from '../api/jellyfin';
import { BCheck, IChevL, IChevR, ICheck, IInfo, IPlay, IPlus, IStar } from './Icons';
import { Logo } from './Logo';
import { refreshUserData } from '../lib/refresh';
import { useTheme } from '../lib/theme';

const INTERVAL = 8000;

/**
 * Featured slideshow at the top of Home (like the Media Bar plugin).
 * Only the current and previous slides exist in the DOM, slides cross-fade with opacity only,
 * the next backdrop is preloaded, and rotation pauses when the bar is off screen or the tab is hidden.
 */
export function MediaBar() {
  const q = useQuery({ queryKey: ['featured'], queryFn: () => api.featured(10), staleTime: 15 * 60_000 });
  const items = useMemo(() => (q.data?.Items ?? []).filter((it) => it.BackdropImageTags?.length), [q.data]);
  const [at, setIdx] = useState(0);
  const idx = at < items.length ? at : 0; // a refresh can bring fewer titles
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const [prev, setPrev] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  const nav = useNavigate();
  const qc = useQueryClient();
  const theme = useTheme();
  const [liked, setLiked] = useState<Record<string, boolean>>({});
  const width = Math.min(1920, Math.round(window.innerWidth * Math.min(window.devicePixelRatio || 1, 1.5)));

  const go = (n: number) => {
    if (!items.length) return;
    setPrev(idx);
    setIdx((n + items.length) % items.length);
  };

  // auto advance
  useEffect(() => {
    if (paused || !visible || items.length < 2) return;
    const t = window.setTimeout(() => go(idx + 1), INTERVAL);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, paused, visible, items.length]);

  // pause when off screen
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.2 });
    io.observe(el);
    const onVis = () => setVisible(!document.hidden && el.getBoundingClientRect().bottom > 0);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [items.length]);

  // preload the next backdrop and logo
  useEffect(() => {
    const n = items[(idx + 1) % (items.length || 1)];
    if (!n) return;
    const a = backdropImage(n, width);
    const l = logoImage(n, 600);
    if (a) new Image().src = a;
    if (l) new Image().src = l;
  }, [idx, items, width]);

  // drop the previous slide after the fade
  useEffect(() => {
    if (prev === null) return;
    const t = window.setTimeout(() => setPrev(null), 900);
    return () => window.clearTimeout(t);
  }, [prev, idx]);

  if (q.isLoading) return <div className="mediabar mediabar--loading" />;
  if (!items.length) return null;

  const slide = (it: Item, state: 'in' | 'out') => {
    const logo = logoImage(it, 600);
    const resume = it.UserData?.PlaybackPositionTicks;
    // Movies play straight away; shows open their page (pick an episode)
    const play = () => (it.Type === 'Movie' ? nav(`/play/${it.Id}${resume ? `?t=${resume}` : ''}`) : nav(`/item/${it.Id}`));
    const toggleList = () => {
      const next = !(liked[it.Id] ?? it.UserData?.Likes);
      setLiked((l) => ({ ...l, [it.Id]: next }));
      api.setLiked(it.Id, next).then(
        () => refreshUserData(qc),
        () => setLiked((l) => ({ ...l, [it.Id]: !next })),
      );
    };
    return (
      <div key={it.Id + state} className={`mb-slide mb-slide--${state}`}>
        <img className="mb-slide__bg" src={backdropImage(it, width)} alt="" decoding="async" />
        <div className="mb-slide__shade" />
        <div className="mb-slide__content">
          <Logo className="mb-slide__logo" src={logo} alt={it.Name}><h2 className="mb-slide__title">{it.Name}</h2></Logo>
          {theme === 'prime' && <div className="mb-included"><BCheck /> In your library</div>}
          <div className="meta">
            {theme === 'apple' ? (
              <span className="mb-appleline">{[it.Genres?.[0], it.ProductionYear, it.OfficialRating, it.Type === 'Movie' ? runtime(it.RunTimeTicks) : null].filter(Boolean).join(' · ')}</span>
            ) : (
              <>
                {it.CommunityRating ? (
                  <span className="meta__star">
                    <IStar /> {it.CommunityRating.toFixed(1)}
                  </span>
                ) : null}
                {yearRange(it) && <span>{yearRange(it)}</span>}
                {it.Type === 'Movie' && it.RunTimeTicks ? <span>{runtime(it.RunTimeTicks)}</span> : null}
                {theme !== 'netflix' && it.OfficialRating && <span className="meta__rating">{it.OfficialRating}</span>}
                {theme === 'vig' && it.CriticRating ? <span>🍅 {it.CriticRating}%</span> : null}
                {theme !== 'netflix' && it.Genres?.slice(0, 3).map((g) => <span key={g}>{g}</span>)}
              </>
            )}
          </div>
          {it.Overview && <p className="mb-slide__overview">{it.Overview}</p>}
          <div className="actions">
            {theme === 'prime' ? (
              <>
                <button className="mb-primeplay" onClick={play}>
                  <span className="mb-primeplay__circle">
                    <IPlay />
                  </span>
                  {resume ? 'Resume' : it.Type === 'Movie' ? 'Play' : 'Watch now'}
                </button>
                <button className="mb-circle" onClick={toggleList} aria-label="Watchlist" title="Watchlist">
                  {liked[it.Id] ?? it.UserData?.Likes ? <ICheck /> : <IPlus />}
                </button>
                <Link className="mb-circle" to={`/item/${it.Id}`} aria-label="Details" title="Details">
                  <IInfo />
                </Link>
              </>
            ) : theme === 'apple' ? (
              <>
                <button className="btn btn--play mb-applebtn" onClick={play}>
                  <IPlay /> {resume ? 'Resume' : 'Play'}
                </button>
                <button className="mb-circle" onClick={toggleList} aria-label="Add to Up Next" title="Add to Up Next">
                  {liked[it.Id] ?? it.UserData?.Likes ? <ICheck /> : <IPlus />}
                </button>
              </>
            ) : (
              <>
                <button className="btn btn--play" onClick={play}>
                  <IPlay /> {resume ? 'Resume' : 'Play'}
                </button>
                <Link className="btn btn--glass" to={`/item/${it.Id}`}>
                  {theme === 'netflix' && (
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                      <circle cx="12" cy="12" r="9" />
                      <path d="M12 11v6M12 7.5v.5" strokeLinecap="round" />
                    </svg>
                  )}
                  {theme === 'netflix' ? 'More Info' : 'More info'}
                </Link>
              </>
            )}
          </div>
        </div>
        {theme === 'netflix' && it.OfficialRating && <div className="mb-maturity">{it.OfficialRating}</div>}
      </div>
    );
  };

  return (
    <div
      className="mediabar"
      ref={root}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      // swipe left/right on touch screens to change slides
      onTouchStart={(e) => {
        const t = e.touches[0];
        swipe.current = { x: t.clientX, y: t.clientY };
      }}
      onTouchEnd={(e) => {
        const s = swipe.current;
        swipe.current = null;
        if (!s || items.length < 2) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - s.x;
        const dy = t.clientY - s.y;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) go(idx + (dx < 0 ? 1 : -1));
      }}
    >
      {prev !== null && items[prev] && slide(items[prev], 'out')}
      {slide(items[idx], 'in')}
      {items.length > 1 && (
        <>
          <button className="mb-arrow mb-arrow--l" onClick={() => go(idx - 1)} aria-label="Previous" tabIndex={-1}>
            <IChevL />
          </button>
          <button className="mb-arrow mb-arrow--r" onClick={() => go(idx + 1)} aria-label="Next" tabIndex={-1}>
            <IChevR />
          </button>
          <div className="mb-dots">
            {items.map((it, i) => (
              <button key={it.Id} className={`mb-dot ${i === idx ? 'on' : ''}`} onClick={() => go(i)} aria-label={`Slide ${i + 1}`} tabIndex={-1} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
