import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, backdropImage, logoImage, runtime, yearRange, type Item } from '../api/jellyfin';
import { IChevL, IChevR, IPlay, IStar } from './Icons';

const INTERVAL = 8000;

/**
 * Featured slideshow at the top of Home (like the Media Bar plugin).
 * Only the current and previous slides exist in the DOM, slides cross-fade with opacity only,
 * the next backdrop is preloaded, and rotation pauses when the bar is off screen or the tab is hidden.
 */
export function MediaBar() {
  const q = useQuery({ queryKey: ['featured'], queryFn: () => api.featured(10), staleTime: 15 * 60_000 });
  const items = (q.data?.Items ?? []).filter((it) => it.BackdropImageTags?.length);
  const [idx, setIdx] = useState(0);
  const [prev, setPrev] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  const nav = useNavigate();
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
    return (
      <div key={it.Id + state} className={`mb-slide mb-slide--${state}`}>
        <img className="mb-slide__bg" src={backdropImage(it, width)} alt="" decoding="async" />
        <div className="mb-slide__shade" />
        <div className="mb-slide__content">
          {logo ? <img className="mb-slide__logo" src={logo} alt={it.Name} decoding="async" /> : <h2 className="mb-slide__title">{it.Name}</h2>}
          <div className="meta">
            {yearRange(it) && <span>{yearRange(it)}</span>}
            {it.OfficialRating && <span className="meta__rating">{it.OfficialRating}</span>}
            {it.CommunityRating ? (
              <span className="meta__star">
                <IStar /> {it.CommunityRating.toFixed(1)}
              </span>
            ) : null}
            {it.CriticRating ? <span>🍅 {it.CriticRating}%</span> : null}
            {it.Type === 'Movie' && it.RunTimeTicks ? <span>{runtime(it.RunTimeTicks)}</span> : null}
            {it.Genres?.slice(0, 3).map((g) => <span key={g}>{g}</span>)}
          </div>
          {it.Overview && <p className="mb-slide__overview">{it.Overview}</p>}
          <div className="actions">
            {it.Type === 'Movie' ? (
              <button className="btn btn--play" onClick={() => nav(`/play/${it.Id}${resume ? `?t=${resume}` : ''}`)}>
                <IPlay /> {resume ? 'Resume' : 'Play'}
              </button>
            ) : (
              <Link className="btn btn--play" to={`/item/${it.Id}`}>
                <IPlay /> Watch
              </Link>
            )}
            <Link className="btn btn--glass" to={`/item/${it.Id}`}>
              More info
            </Link>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="mediabar" ref={root} onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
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
