import { memo, useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/jellyfin';
import { useAuth } from '../lib/auth';
import { IBookmark, IDownload, IHeart, ISearch } from './Icons';
import { ThemePicker } from './ThemePicker';

const LibIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
    <rect x="3" y="5" width="18" height="13" rx="2" />
    <path d="M8 21h8" strokeLinecap="round" />
  </svg>
);
const CollIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
    <rect x="6" y="6" width="14" height="14" rx="2" />
    <path d="M3 16V4a1 1 0 0 1 1-1h12" strokeLinecap="round" />
  </svg>
);
const DiscIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
    <circle cx="12" cy="12" r="9" />
    <path d="m15.5 8.5-2 5-5 2 2-5z" strokeLinejoin="round" />
  </svg>
);

export const Nav = memo(function Nav() {
  const { session, signOut } = useAuth();
  const nav = useNavigate();
  const [menu, setMenu] = useState(false);
  const header = useRef<HTMLElement>(null);
  // Toggle a class only when crossing the threshold (no React re-render per scroll event).
  useEffect(() => {
    let top: boolean | null = null;
    let raf = 0;
    const check = () => {
      raf = 0;
      const t = window.scrollY < 40;
      if (t !== top) {
        top = t;
        header.current?.classList.toggle('nav--top', t);
      }
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(check);
    };
    check();
    addEventListener('scroll', onScroll, { passive: true });
    return () => removeEventListener('scroll', onScroll);
  }, []);
  const views = useQuery({ queryKey: ['views'], queryFn: api.views, staleTime: 10 * 60_000 });
  const libs = (views.data?.Items ?? []).filter((v) => v.CollectionType === 'movies' || v.CollectionType === 'tvshows');

  return (
    <header className="nav" ref={header}>
      <Link to="/" className="nav__brand">
        <img src="/icon.svg" alt="" width={26} height={26} />
        <span>Vig's Server</span>
      </Link>
      <nav className="nav__links">
        <NavLink to="/favorites">
          <IHeart /> <span>Favorites</span>
        </NavLink>
        {libs.map((l) => (
          <NavLink key={l.Id} to={`/library/${l.Id}`}>
            <LibIcon /> <span>{l.Name}</span>
          </NavLink>
        ))}
        <NavLink to="/requests">
          <IDownload /> <span>Requests</span>
        </NavLink>
        <NavLink to="/watchlist">
          <IBookmark /> <span>Watchlist</span>
        </NavLink>
        <NavLink to="/collections">
          <CollIcon /> <span>Collections</span>
        </NavLink>
        <NavLink to="/discover/movie">
          <DiscIcon /> <span>Discover Movies</span>
        </NavLink>
        <NavLink to="/discover/tv">
          <DiscIcon /> <span>Discover TV</span>
        </NavLink>
      </nav>
      <div className="nav__right">
        <ThemePicker />
        <button className="iconbtn" onClick={() => nav('/search')} aria-label="Search">
          <ISearch />
        </button>
        <div className="nav__user">
          <button className="avatar" onClick={() => setMenu((m) => !m)} aria-label="Account">
            {session?.userName?.[0]?.toUpperCase() ?? '?'}
          </button>
          {menu && (
            <div className="menu" onMouseLeave={() => setMenu(false)}>
              <div className="menu__name">{session?.userName}</div>
              <a href="/jf/web/" className="menu__item">
                Open classic Jellyfin
              </a>
              <button className="menu__item" onClick={() => signOut()}>
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
});
