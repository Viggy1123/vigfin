import { memo, useEffect, useRef } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/jellyfin';
import { useTheme, type ThemeId } from '../lib/theme';
import { IBookmark, IDownload, IHeart, ISearch } from './Icons';
import { ThemePicker } from './ThemePicker';
import { UserMenu } from './UserMenu';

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

interface L {
  to: string;
  label: string;
  icon?: React.ReactNode;
  end?: boolean;
}

function links(theme: ThemeId, movies?: string, shows?: string): L[] {
  const lib = (id: string | undefined, label: string): L[] => (id ? [{ to: `/library/${id}`, label }] : []);
  switch (theme) {
    case 'netflix':
      return [
        { to: '/', label: 'Home', end: true },
        ...lib(shows, 'TV Shows'),
        ...lib(movies, 'Movies'),
        { to: '/discover/movie', label: 'New & Popular' },
        { to: '/watchlist', label: 'My List' },
        { to: '/requests', label: 'Requests' },
        { to: '/collections', label: 'Collections' },
      ];
    case 'apple':
      return [
        { to: '/search', label: 'Search', icon: <ISearch /> },
        { to: '/', label: 'Home', end: true },
        ...lib(shows, 'TV Shows'),
        ...lib(movies, 'Movies'),
        { to: '/discover/movie', label: 'Discover' },
        { to: '/requests', label: 'Requests' },
        { to: '/watchlist', label: 'Up Next' },
        { to: '/collections', label: 'Library' },
      ];
    case 'prime':
      return [
        { to: '/', label: 'Home', end: true },
        ...lib(movies, 'Movies'),
        ...lib(shows, 'TV Shows'),
        { to: '/discover/movie', label: 'Discover' },
        { to: '/requests', label: 'Requests' },
        { to: '/collections', label: 'Collections' },
        { to: '/watchlist', label: 'My Stuff' },
      ];
    default:
      return [
        ...lib(movies, 'Movies').map((l) => ({ ...l, icon: <LibIcon /> })),
        ...lib(shows, 'TV Shows').map((l) => ({ ...l, icon: <LibIcon /> })),
        { to: '/collections', label: 'Collections', icon: <CollIcon /> },
        { to: '/discover/movie', label: 'Discover Movies', icon: <DiscIcon /> },
        { to: '/discover/tv', label: 'Discover TV', icon: <DiscIcon /> },
        { to: '/favorites', label: 'Favorites', icon: <IHeart /> },
        { to: '/watchlist', label: 'Watchlist', icon: <IBookmark /> },
        { to: '/requests', label: 'Requests', icon: <IDownload /> },
      ];
  }
}

const BRAND: Record<ThemeId, string> = { vig: "Vig's Server", netflix: "VIG'S", apple: "Vig's TV", prime: "vig's server" };

export const Nav = memo(function Nav() {
  const nav = useNavigate();
  const theme = useTheme();
  const header = useRef<HTMLElement>(null);
  const views = useQuery({ queryKey: ['views'], queryFn: api.views, staleTime: 10 * 60_000 });
  const movies = views.data?.Items.find((v) => v.CollectionType === 'movies')?.Id;
  const shows = views.data?.Items.find((v) => v.CollectionType === 'tvshows')?.Id;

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

  return (
    <header className="nav" ref={header}>
      <Link to="/" className="nav__brand">
        {theme === 'vig' && <img src="/icon.svg" alt="" width={26} height={26} />}
        <span>{BRAND[theme]}</span>
      </Link>
      <nav className="nav__links">
        {links(theme, movies, shows).map((l) => (
          <NavLink key={l.to + l.label} to={l.to} end={l.end}>
            {l.icon} <span>{l.label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="nav__right">
        <ThemePicker />
        {theme !== 'apple' && (
          <button className="iconbtn" onClick={() => nav('/search')} aria-label="Search">
            <ISearch />
          </button>
        )}
        <UserMenu />
      </div>
    </header>
  );
});
