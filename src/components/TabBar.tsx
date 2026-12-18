import { memo } from 'react';
import { NavLink } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/jellyfin';
import { useTheme, type ThemeId } from '../lib/theme';
import { useHasLive } from './Nav';

/** Phone-only bottom tab bar (hidden on wider screens by CSS), with each theme's own tab set. */
const s = { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;
const IHome = () => (<svg {...s}><path d="M3.5 10.5 12 3.5l8.5 7V20a.5.5 0 0 1-.5.5h-5v-6h-6v6H4a.5.5 0 0 1-.5-.5z" /></svg>);
const ISearch = () => (<svg {...s}><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></svg>);
const IFilm = () => (<svg {...s}><rect x="3.5" y="4" width="17" height="16" rx="2" /><path d="M7.5 4v16M16.5 4v16M3.5 9h4M3.5 15h4M16.5 9h4M16.5 15h4" /></svg>);
const ITv = () => (<svg {...s}><rect x="3" y="5" width="18" height="12" rx="2" /><path d="M8 21h8" /></svg>);
const ICompass = () => (<svg {...s}><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5z" /></svg>);
const IFlame = () => (<svg {...s}><path d="M12 21c4 0 7-2.8 7-6.8 0-3.9-3-6.2-4.3-9.7-2.2 1.6-3 3.6-3.2 5.5C10.3 9 9.6 8 9.2 6.8 6.8 8.7 5 11.5 5 14.2 5 18.2 8 21 12 21z" /></svg>);
const IList = () => (<svg {...s}><path d="M6 3.5h12v17l-6-4-6 4z" /></svg>);
const IPlus = () => (<svg {...s}><path d="M12 5v14M5 12h14" /></svg>);
const ILive = () => (<svg {...s}><rect x="3" y="7" width="18" height="13" rx="2" /><path d="m8 3 4 4 4-4" /></svg>);
const IReq = () => (<svg {...s}><path d="M12 4v11m-5-5 5 5 5-5M5 20h14" /></svg>);

interface Tab {
  to: string;
  label: string;
  icon: React.ReactNode;
  end?: boolean;
}

function tabs(theme: ThemeId, movies?: string, shows?: string): Tab[] {
  const lib = (id: string | undefined, label: string, icon: React.ReactNode): Tab[] => (id ? [{ to: `/library/${id}`, label, icon }] : []);
  const home: Tab = { to: '/', label: 'Home', icon: <IHome />, end: true };
  const search: Tab = { to: '/search', label: 'Search', icon: <ISearch /> };
  const requests: Tab = { to: '/requests', label: 'Requests', icon: <IReq /> };
  switch (theme) {
    case 'netflix':
      return [home, { to: '/discover/movie', label: 'New & Hot', icon: <IFlame /> }, search, { to: '/watchlist', label: 'My List', icon: <IList /> }, requests];
    case 'apple':
      return [{ ...home, label: 'Home' }, ...lib(movies, 'Movies', <IFilm />), ...lib(shows, 'TV Shows', <ITv />), { to: '/watchlist', label: 'Up Next', icon: <IList /> }, search];
    case 'prime':
      return [home, { to: '/discover/movie', label: 'Discover', icon: <ICompass /> }, search, requests, { to: '/watchlist', label: 'My Stuff', icon: <IList /> }];
    case 'disney':
      return [home, search, ...lib(movies, 'Movies', <IFilm />), ...lib(shows, 'Series', <ITv />), { to: '/watchlist', label: 'Watchlist', icon: <IPlus /> }];
    default:
      return [home, ...lib(movies, 'Movies', <IFilm />), ...lib(shows, 'TV', <ITv />), { to: '/discover/movie', label: 'Discover', icon: <ICompass /> }, requests];
  }
}

export const TabBar = memo(function TabBar() {
  const theme = useTheme();
  const views = useQuery({ queryKey: ['views'], queryFn: api.views, staleTime: 10 * 60_000 });
  const movies = views.data?.Items.find((v) => v.CollectionType === 'movies')?.Id;
  const shows = views.data?.Items.find((v) => v.CollectionType === 'tvshows')?.Id;
  const hasLive = useHasLive();
  let list = tabs(theme, movies, shows);
  if (hasLive) {
    // Live TV takes the Discover slot on phones (Discover is still in the top menu); otherwise it is added before the last tab
    const liveTab: Tab = { to: '/guide', label: 'Live', icon: <ILive /> };
    const i = list.findIndex((t) => t.to === '/discover/movie');
    list = i >= 0 ? list.map((t, j) => (j === i ? liveTab : t)) : [...list.slice(0, -1), liveTab, ...list.slice(-1)];
  }
  return (
    <nav className="tabbar" aria-label="Main">
      {list.map((t) => (
        <NavLink key={t.to + t.label} to={t.to} end={t.end} className="tabbar__tab">
          {t.icon}
          <span>{t.label}</span>
        </NavLink>
      ))}
    </nav>
  );
});
