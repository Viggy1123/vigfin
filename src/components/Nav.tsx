import { memo, useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/jellyfin';
import { live } from '../api/livetv';
import { useTheme, type ThemeId } from '../lib/theme';
import { IBookmark, IDownload, IHeart, ISearch } from './Icons';
import { ThemePicker } from './ThemePicker';
import { TvButton } from './TvButton';
import { UserMenu } from './UserMenu';

const LibIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
    <rect x="3" y="5" width="18" height="13" rx="2" />
    <path d="M8 21h8" strokeLinecap="round" />
  </svg>
);
const LiveIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
    <rect x="3" y="7" width="18" height="13" rx="2" />
    <path d="m8 3 4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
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

function links(theme: ThemeId, movies?: string, shows?: string, hasLive?: boolean): L[] {
  const tv: L[] = hasLive ? [{ to: '/guide', label: 'Live TV' }] : [];
  const lib = (id: string | undefined, label: string): L[] => (id ? [{ to: `/library/${id}`, label }] : []);
  switch (theme) {
    case 'netflix':
      return [
        { to: '/', label: 'Home', end: true },
        ...lib(shows, 'TV Shows'),
        ...lib(movies, 'Movies'),
        ...tv,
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
        ...tv,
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
        ...tv,
        { to: '/discover/movie', label: 'Discover' },
        { to: '/requests', label: 'Requests' },
        { to: '/collections', label: 'Collections' },
        { to: '/watchlist', label: 'My Stuff' },
      ];
    case 'disney':
      return [
        { to: '/', label: 'Home', end: true, icon: <DsHome /> },
        { to: '/search', label: 'Search', icon: <ISearch /> },
        { to: '/watchlist', label: 'Watchlist', icon: <DsPlus /> },
        ...lib(movies, 'Movies').map((l) => ({ ...l, icon: <DsFilm /> })),
        ...lib(shows, 'Series').map((l) => ({ ...l, icon: <DsTv /> })),
        ...tv.map((l) => ({ ...l, icon: <DsTv /> })),
        { to: '/discover/movie', label: 'Discover', icon: <DsStar /> },
        { to: '/requests', label: 'Requests', icon: <IDownload /> },
      ];
    default:
      // Favorites sits on the right as a heart; Collections and Watchlist live under More (see VIG_MORE)
      return [
        ...lib(movies, 'Movies').map((l) => ({ ...l, icon: <LibIcon /> })),
        ...lib(shows, 'TV Shows').map((l) => ({ ...l, icon: <LibIcon /> })),
        ...tv.map((l) => ({ ...l, icon: <LiveIcon /> })),
        { to: '/discover/movie', label: 'Discover Movies', icon: <DiscIcon /> },
        { to: '/discover/tv', label: 'Discover TV', icon: <DiscIcon /> },
        { to: '/requests', label: 'Requests', icon: <IDownload /> },
      ];
  }
}

const VIG_MORE: (L & { phone?: boolean })[] = [
  // on phones the links above are hidden and Live TV takes Discover's place in the tab bar
  { to: '/discover/movie', label: 'Discover', icon: <DiscIcon />, phone: true },
  { to: '/watchlist', label: 'Watchlist', icon: <IBookmark /> },
  { to: '/collections', label: 'Collections', icon: <CollIcon /> },
];

function MoreMenu({ items }: { items: typeof VIG_MORE }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  const active = items.some((i) => !i.phone && pathname.startsWith(i.to));
  useEffect(() => setOpen(false), [pathname]);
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
    <div className="nav__more" ref={ref}>
      <button className={`nav__morebtn ${active ? 'active' : ''}`} onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        <span>More</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="m6 9 6 6 6-6z" /></svg>
      </button>
      {open && (
        <div className="menu nav__moremenu" role="menu">
          {items.map((i) => (
            <NavLink key={i.to} to={i.to} role="menuitem" className={`menu__item nav__moreitem ${i.phone ? 'phone-only' : ''}`}>
              {i.icon} {i.label}
            </NavLink>
          ))}
        </div>
      )}
    </div>
  );
}

const BRAND: Record<ThemeId, string> = { vig: "Vig's Server", netflix: "VIG'S", apple: "Vig's TV", prime: "Vig's Server", disney: "Vig's" };
const ds = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': true } as const;
const DsHome = () => (<svg {...ds}><path d="M12 3.2 2.8 11h2.7v9.3h5V14.5h3v5.8h5V11h2.7z" /></svg>);
const DsPlus = () => (<svg {...ds}><path d="M10.8 4h2.4v6.8H20v2.4h-6.8V20h-2.4v-6.8H4v-2.4h6.8z" /></svg>);
const DsStar = () => (<svg {...ds}><path d="m12 2.8 2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8z" /></svg>);
const DsFilm = () => (<svg {...ds}><path d="M4 4h16v16H4zm2 2v2h2V6zm10 0v2h2V6zM6 10v4h2v-4zm10 0v4h2v-4zM6 16v2h2v-2zm10 0v2h2v-2zm-6-10v12h4V6z" /></svg>);
const DsTv = () => (<svg {...ds}><path d="M3 6h18v12H3zm2 2v8h14V8zm3 11.5h8V21H8z" /></svg>);

/** Live TV shows up in the menus only once Jellyfin has channels. */
export function useHasLive() {
  const q = useQuery({ queryKey: ['live', 'channels'], queryFn: live.channels, staleTime: 10 * 60_000, retry: false });
  return !!q.data?.length;
}

export const Nav = memo(function Nav() {
  const nav = useNavigate();
  const theme = useTheme();
  const header = useRef<HTMLElement>(null);
  const views = useQuery({ queryKey: ['views'], queryFn: api.views, staleTime: 10 * 60_000 });
  const movies = views.data?.Items.find((v) => v.CollectionType === 'movies')?.Id;
  const shows = views.data?.Items.find((v) => v.CollectionType === 'tvshows')?.Id;
  const hasLive = useHasLive();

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
    <header className={`nav ${theme === 'vig' ? 'nav--more' : ''}`} ref={header}>
      <Link to="/" className="nav__brand">
        {theme === 'vig' && <img src="/icon.svg?v=2" alt="" width={26} height={26} />}
        <span>{BRAND[theme]}</span>
        {theme === 'disney' && <i className="nav__plus">+</i>}
      </Link>
      <nav className="nav__links">
        {links(theme, movies, shows, hasLive).map((l) => (
          <NavLink key={l.to + l.label} to={l.to} end={l.end}>
            {l.icon} <span>{l.label}</span>
          </NavLink>
        ))}
      </nav>
      {theme === 'vig' && <MoreMenu items={VIG_MORE} />}
      <div className="nav__right">
        <ThemePicker />
        <TvButton />
        {theme === 'vig' && (
          <NavLink to="/favorites" className="iconbtn nav__fav" aria-label="Favorites" title="Favorites">
            <IHeart />
          </NavLink>
        )}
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
