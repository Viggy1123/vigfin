import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/jellyfin';
import { live } from '../api/livetv';
import { useAuth } from '../lib/auth';
import { useRemoteControl } from '../lib/remote';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { follows, onPartyEvent, resumeParty, useParty } from '../lib/party';
import { showMessage } from '../lib/remote';
import { RemoteMessage } from '../components/RemoteMessage';
import { useTheme, type ThemeId } from '../lib/theme';
import { focusEl, useFocusMemory } from './focus';
import { useBack, useKeys } from './keys';
import { exitApp } from './platform';
import { clock, Menu, Spinner } from './ui';
import { Home } from './pages/Home';
import { Login } from './pages/Login';

const Library = lazy(() => import('./pages/Library'));
const Detail = lazy(() => import('./pages/Detail'));
const Search = lazy(() => import('./pages/Search'));
const Discover = lazy(() => import('./pages/Discover'));
const DiscoverDetail = lazy(() => import('./pages/DiscoverDetail'));
const Guide = lazy(() => import('./pages/Guide'));
const Live = lazy(() => import('./pages/Live'));
const Player = lazy(() => import('./pages/Player'));
const Party = lazy(() => import('./pages/Party'));
const Settings = lazy(() => import('./pages/Settings'));

const BRAND: Record<ThemeId, string> = { vig: "Vig's Server", netflix: "VIG'S", apple: "Vig's TV", prime: "Vig's Server", disney: "Vig's+" };

function Clock() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(t);
  }, []);
  return <time className="nav__clock">{clock(now)}</time>;
}

function Nav() {
  const nav = useNavigate();
  const theme = useTheme();
  const { pathname } = useLocation();
  const views = useQuery({ queryKey: ['views'], queryFn: api.views, staleTime: 10 * 60_000 });
  const channels = useQuery({ queryKey: ['live', 'channels'], queryFn: live.channels, staleTime: 10 * 60_000, retry: false });
  const lib = (type: string, label: string) => {
    const v = views.data?.Items.find((x) => x.CollectionType === type);
    return v ? [{ to: `/library/${v.Id}`, label }] : [];
  };
  const links = [
    { to: '/search', label: 'Search' },
    { to: '/', label: 'Home' },
    ...lib('movies', 'Movies'),
    ...lib('tvshows', theme === 'disney' ? 'Series' : 'TV Shows'),
    ...(channels.data?.length ? [{ to: '/guide', label: 'Live TV' }] : []),
    { to: '/discover', label: 'Discover' },
    { to: '/watchlist', label: theme === 'netflix' ? 'My List' : 'My Stuff' },
    { to: '/party', label: 'Watch Party' },
    { to: '/settings', label: 'Settings' },
  ];
  return (
    <header className="nav" data-row>
      <span className="nav__brand">
        {theme === 'vig' && <img src="/icon.svg?v=2" alt="" />}
        {BRAND[theme]}
      </span>
      {links.map((l) => {
        const on = l.to === '/' ? pathname === '/' : pathname.startsWith(l.to);
        return (
          <button key={l.to} className={on ? 'on' : ''} data-current={on ? '' : undefined} onClick={() => nav(l.to, { replace: on })}>
            {l.label}
          </button>
        );
      })}
      <Clock />
    </header>
  );
}

export function App() {
  const { session } = useAuth();
  const { pathname } = useLocation();
  const nav = useNavigate();
  const back = useBack();
  const [leaving, setLeaving] = useState(false);
  useFocusMemory();
  useRemoteControl(!!session);
  useEffect(() => {
    resumeParty();
    return onPartyEvent((e) => e.type === 'over' && showMessage('Watch party', e.why, 6000));
  }, []);
  // the party picked its first video while this TV was in it, on whatever page
  const party = useParty();
  const picked = party.status === 'on' ? party.state.item : undefined;
  const empty = useRef(false);
  useEffect(() => {
    if (picked && empty.current && follows()) nav(`/play/${picked}`);
    if (picked !== undefined) empty.current = !picked;
  }, [picked, nav]);
  // Back: deeper pages go back, Home first returns to the menu bar, then offers to exit
  useKeys((a) => {
    if (a !== 'back') return false;
    if (session && pathname !== '/') {
      back();
      return true;
    }
    const top = document.querySelector<HTMLElement>('.nav [data-current]');
    if (top && !document.querySelector('.nav')!.contains(document.activeElement)) focusEl(top);
    else setLeaving(true);
    return true;
  });
  const full = /^\/(play|live)\//.test(pathname);
  return (
    <>
      {!session ? (
        <Login />
      ) : (
        <>
          {!full && <Nav />}
          <main>
            <ErrorBoundary at={pathname}>
            <Suspense fallback={<Spinner />}>
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/library/:id" element={<Library key={pathname} />} />
                <Route path="/collection/:id" element={<Library key={pathname} />} />
                <Route path="/person/:id" element={<Library key={pathname} />} />
                <Route path="/watchlist" element={<Library key={pathname} />} />
                <Route path="/item/:id" element={<Detail key={pathname} />} />
                <Route path="/search" element={<Search />} />
                <Route path="/discover" element={<Discover />} />
                <Route path="/discover/:type/:id" element={<DiscoverDetail key={pathname} />} />
                <Route path="/guide" element={<Guide />} />
                <Route path="/live/:id" element={<Live />} />
                <Route path="/play/:id" element={<Player key={pathname} />} />
                <Route path="/party" element={<Party />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
            </ErrorBoundary>
          </main>
          <RemoteMessage />
        </>
      )}
      {leaving && (
        <Menu
          title="Exit Vigfin?"
          onClose={() => setLeaving(false)}
          options={[
            { label: 'Stay', pick: () => setLeaving(false) },
            { label: 'Exit', pick: () => (setLeaving(false), exitApp()) },
          ]}
        />
      )}
    </>
  );
}
