import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { HoverPreview } from './components/HoverPreview';
import { hidePreview } from './lib/hoverPreview';
import { ItemMenu } from './components/ItemMenu';
import { Nav } from './components/Nav';
import { TabBar } from './components/TabBar';
import { useScrollMemory } from './lib/scrollMemory';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useSwipeBack } from './lib/swipeBack';
import { Spinner } from './components/Status';
import { useAuth } from './lib/auth';
import { Home } from './pages/Home';
import { Intro } from './components/Intro';
import { PartyBar } from './components/PartyBar';
import { PartySheet } from './components/PartySheet';
import { PlayRoute } from './components/PlayRoute';
import { RemoteMessage } from './components/RemoteMessage';
import { useRemoteControl } from './lib/remote';
import { Login } from './pages/Login';

// Everything but Home and Login is code-split so first paint stays small.
const Library = lazy(() => import('./pages/Library'));
const Explore = lazy(() => import('./pages/Explore'));
const ItemPage = lazy(() => import('./pages/ItemPage'));
const Collection = lazy(() => import('./pages/Collection'));
const Collections = lazy(() => import('./pages/Collections'));
const Favorites = lazy(() => import('./pages/Favorites'));
const Watchlist = lazy(() => import('./pages/Watchlist'));
const Requests = lazy(() => import('./pages/Requests'));
const Discover = lazy(() => import('./pages/Discover'));
const DiscoverDetail = lazy(() => import('./pages/DiscoverDetail'));
const Genre = lazy(() => import('./pages/Genres'));
const Holiday = lazy(() => import('./pages/Holiday'));
const Holidays = lazy(() => import('./pages/Holiday').then((m) => ({ default: m.Holidays })));
const DiscoverCollection = lazy(() => import('./pages/DiscoverCollection'));
const Search = lazy(() => import('./pages/Search'));
const Player = lazy(() => import('./pages/Player'));
const Party = lazy(() => import('./pages/Party'));
const Guide = lazy(() => import('./pages/Guide'));
const LiveTv = lazy(() => import('./pages/LiveTv'));

function ScrollMemory() {
  useScrollMemory(hidePreview);
  return null;
}

export function App() {
  const { session } = useAuth();
  const loc = useLocation();
  useRemoteControl(!!session);
  useSwipeBack();
  if (!session) return <Login />;
  const inPlayer = loc.pathname.startsWith('/play/') || loc.pathname.startsWith('/live/');
  return (
    <>
      <ScrollMemory />
      {!inPlayer && <Nav />}
      <main className={inPlayer ? '' : 'main'}>
        <ErrorBoundary at={loc.pathname}>
        <Suspense fallback={<Spinner />}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/library/:id" element={<Library />} />
            <Route path="/item/:id" element={<ItemPage />} />
            <Route path="/collection/:id" element={<Collection />} />
            <Route path="/collections" element={<Collections />} />
            <Route path="/favorites" element={<Favorites />} />
            <Route path="/watchlist" element={<Watchlist />} />
            <Route path="/requests" element={<Requests />} />
            <Route path="/discover/:type" element={<Discover />} />
            <Route path="/genre/:name" element={<Genre />} />
            <Route path="/holiday/:key" element={<Holiday />} />
            <Route path="/holidays" element={<Holidays />} />
            <Route path="/discover/collection/:id" element={<DiscoverCollection />} />
            <Route path="/discover/:type/:id" element={<DiscoverDetail />} />
            <Route path="/explore/:key" element={<Explore />} />
            <Route path="/search" element={<Search />} />
            <Route path="/play/:id" element={<PlayRoute><Player /></PlayRoute>} />
            <Route path="/party" element={<Party />} />
            <Route path="/party/:code" element={<Party />} />
            <Route path="/guide" element={<Guide />} />
            <Route path="/live/:id" element={<LiveTv />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
        </ErrorBoundary>
      </main>
      {!inPlayer && <TabBar />}
      <HoverPreview />
      <ItemMenu />
      <Intro />
      <PartySheet />
      <PartyBar />
      <RemoteMessage />
    </>
  );
}
