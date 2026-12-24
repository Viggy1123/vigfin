import { lazy, Suspense, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, session, type Item } from '../api/jellyfin';
import { seerr } from '../api/seerr';
import { LandscapeCard, PosterCard, RankCard, SeerrCard } from '../components/Cards';
import { MediaBar } from '../components/MediaBar';
import { RequestCard } from '../components/RequestCard';
import { Row } from '../components/Row';
import { useSeerrUser } from '../lib/useSeerr';
import { nextHoliday, useHoliday, type Holiday as HolidayT } from '../lib/holidays';
import { useNear } from '../lib/useNear';
import { useTheme } from '../lib/theme';

const BecauseYouWatched = lazy(() => import('../components/BecauseYouWatched'));
const SERVER = "Vig's Server";

// ---------- data hooks (shared by every theme, cached by react-query) ----------
function useLibs() {
  const views = useQuery({ queryKey: ['views'], queryFn: api.views, staleTime: 10 * 60_000 });
  const items = views.data?.Items ?? [];
  return { movies: items.find((v) => v.CollectionType === 'movies'), shows: items.find((v) => v.CollectionType === 'tvshows'), all: items.filter((v) => v.CollectionType === 'movies' || v.CollectionType === 'tvshows') };
}
const useResume = () => useQuery({ queryKey: ['resume'], queryFn: () => api.resume() });
const useNextUp = () => useQuery({ queryKey: ['nextup'], queryFn: () => api.nextUp() });
const useLatest = (lib?: Item) => useQuery({ queryKey: ['latest', lib?.Id], queryFn: () => api.latest(lib!.Id), enabled: !!lib });
const useTop = (type: 'Movie' | 'Series') => useQuery({ queryKey: ['top10', type], queryFn: () => api.top10(type), staleTime: 30 * 60_000 });
const useList = () =>
  useQuery({ queryKey: ['watchlist', 'row'], queryFn: () => api.rowItems({ filters: 'Likes', includeItemTypes: 'Movie,Series', sortBy: 'DateCreated', sortOrder: 'Descending' }) });

/**
 * Rows from Seerr go out to the internet for every title, so they wait until someone scrolls near them. Until then a
 * row-sized space holds their place. Once opened they stay open, so Back finds the page as it was.
 */
const opened = new Set<string>();
function WhenNear({ id, margin, children }: { id: string; margin?: string; children: ReactNode }) {
  const [ref, near] = useNear<HTMLDivElement>(opened.has(id), margin);
  if (near) {
    opened.add(id);
    return children;
  }
  return <div ref={ref} className="row row--waiting" />;
}

type Kind = 'land' | 'poster';
function ItemsRow({ title, items, kind = 'land', loading, href, resume }: { title: string; items?: Item[]; kind?: Kind; loading?: boolean; href?: string; resume?: boolean }) {
  if (!loading && !items?.length) return null;
  return (
    <Row title={title} kind={kind} loading={loading} href={href}>
      {items?.map((it) => (kind === 'land' ? <LandscapeCard key={it.Id} it={it} context={resume ? 'resume' : undefined} /> : <PosterCard key={it.Id} it={it} />))}
    </Row>
  );
}
function TopRow({ title, type }: { title: string; type: 'Movie' | 'Series' }) {
  const q = useTop(type);
  if (!q.isLoading && !q.data?.Items.length) return null;
  return (
    <Row title={title} kind="rank" loading={q.isLoading}>
      {q.data?.Items.map((it, i) => <RankCard key={it.Id} it={it} rank={i + 1} />)}
    </Row>
  );
}
interface SeerrRowProps {
  title: string;
  k: string;
  fn: () => ReturnType<typeof seerr.trending>;
  landscape?: boolean;
  href?: string;
}
function SeerrRow(p: SeerrRowProps) {
  const me = useSeerrUser();
  if (!me.data) return null;
  return (
    <WhenNear id={p.k}>
      <SeerrRowBody {...p} />
    </WhenNear>
  );
}
function SeerrRowBody({ title, k, fn, landscape, href }: SeerrRowProps) {
  const me = useSeerrUser();
  const q = useQuery({ queryKey: ['seerr', 'discover', k], queryFn: fn, enabled: !!me.data, staleTime: 30 * 60_000 });
  if (!me.data) return null;
  const list = (q.data?.results ?? []).filter((r) => r.mediaType !== 'person');
  if (!q.isLoading && !list.length) return null;
  return (
    <Row title={title} kind={landscape ? 'land' : 'poster'} loading={q.isLoading} href={href}>
      {list.map((r) => (
        <SeerrCard key={`${r.mediaType}${r.id}`} r={r} landscape={landscape} mixed={k === 'trending'} />
      ))}
    </Row>
  );
}
/** A row for the holiday coming up next: what's on the server first, then what can be requested. */
function HolidayRows() {
  const h = nextHoliday();
  const me = useSeerrUser();
  if (!me.data) return null;
  return (
    <WhenNear id="holiday">
      <HolidayRow key={h.key} h={h} />
    </WhenNear>
  );
}
function HolidayRow({ h }: { h: HolidayT }) {
  const me = useSeerrUser();
  const d = useHoliday(h, !!me.data);
  if (!me.data || d.noKeywords || (!d.loading && !d.have.length && !d.missing.length)) return null;
  return (
    <Row title={`${h.icon} ${h.title}`} loading={d.loading} href={`/holiday/${h.key}`}>
      {[...d.have, ...d.missing].slice(0, 30).map((r) => (
        <SeerrCard key={r.id} r={r} toServer />
      ))}
    </Row>
  );
}
/** Looks through the whole library, so it waits for someone to scroll there, and for the rows above to take their place first. */
function Because(p: { n: number; kind?: Kind }) {
  const { all } = useLibs();
  const resume = useResume();
  const nextUp = useNextUp();
  if (!all.length || resume.isLoading || nextUp.isLoading) return null;
  return (
    <WhenNear id={`because${p.n}`} margin="200px">
      <Suspense fallback={<div className="row row--waiting" />}>
        <BecauseYouWatched {...p} />
      </Suspense>
    </WhenNear>
  );
}
function RequestsRow({ title }: { title: string }) {
  const me = useSeerrUser();
  if (!me.data) return null;
  return (
    <WhenNear id="requests">
      <RequestsRowBody title={title} />
    </WhenNear>
  );
}
function RequestsRowBody({ title }: { title: string }) {
  const me = useSeerrUser();
  const q = useQuery({ queryKey: ['seerr', 'requests', me.data?.id], queryFn: () => seerr.requests(me.data!.id, 20), enabled: !!me.data });
  if (!q.data?.results.length) return null;
  return (
    <Row title={title} href="/requests" kind="land">
      {q.data.results.map((r) => (
        <RequestCard key={r.id} req={r} />
      ))}
    </Row>
  );
}
function merge(a?: Item[], b?: Item[]) {
  const seen = new Set<string>();
  return [...(a ?? []), ...(b ?? [])].filter((i) => (seen.has(i.Id) ? false : (seen.add(i.Id), true)));
}

// ---------- layouts ----------
function VigHome() {
  const { all } = useLibs();
  const resume = useResume();
  const nextUp = useNextUp();
  return (
    <>
      <MediaBar />
      <ItemsRow title="Continue Watching" items={resume.data?.Items} resume />
      <ItemsRow title="Next Up" items={nextUp.data?.Items} />
      <HolidayRows />
      {all.map((l) => (
        <LatestRow key={l.Id} lib={l} title={`Recently Added ${l.Name}`} />
      ))}
      <Because n={0} />
      <Because n={1} />
      <RequestsRow title="My Requests" />
      <SeerrRow title="Discover Movies" k="movies" fn={() => seerr.movies()} href="/explore/movies" />
      <Because n={2} />
      <SeerrRow title="Discover TV Shows" k="tv" fn={() => seerr.tv()} href="/explore/tv" />
    </>
  );
}
function LatestRow({ lib, title, kind = 'land' }: { lib: Item; title: string; kind?: Kind }) {
  const q = useLatest(lib);
  return <ItemsRow title={title} items={q.data} kind={kind} loading={q.isLoading} href={`/library/${lib.Id}`} />;
}

function NetflixHome() {
  const { movies, shows } = useLibs();
  const resume = useResume();
  const nextUp = useNextUp();
  const list = useList();
  return (
    <>
      <MediaBar />
      <ItemsRow title={`Continue Watching for ${session().userName}`} items={merge(resume.data?.Items, nextUp.data?.Items)} resume />
      <TopRow title={`Top 10 Movies on ${SERVER} Today`} type="Movie" />
      <HolidayRows />
      {movies && <LatestRow lib={movies} title={`New on ${SERVER}`} />}
      <Because n={0} />
      <ItemsRow title="My List" items={list.data?.Items} href="/watchlist" />
      {shows && <LatestRow lib={shows} title="TV Shows" />}
      <Because n={1} />
      <TopRow title="Top 10 TV Shows Today" type="Series" />
      <SeerrRow title="Trending Now" k="trending" fn={() => seerr.trending()} landscape href="/explore/trending" />
      <Because n={2} />
      <RequestsRow title="Your Requests" />
      <SeerrRow title="Coming Soon" k="upcoming-movies" fn={() => seerr.upcomingMovies()} landscape href="/explore/upcoming-movies" />
    </>
  );
}

function AppleHome() {
  const { movies, shows } = useLibs();
  const resume = useResume();
  const nextUp = useNextUp();
  const list = useList();
  return (
    <>
      <MediaBar />
      <ItemsRow title="Up Next" items={merge(resume.data?.Items, nextUp.data?.Items)} resume />
      {movies && <LatestRow lib={movies} title="New Movies" kind="poster" />}
      <HolidayRows />
      {shows && <LatestRow lib={shows} title="New Episodes & Shows" kind="poster" />}
      <Because n={0} />
      <TopRow title="Top Movies" type="Movie" />
      <ItemsRow title="Watchlist" items={list.data?.Items} kind="poster" href="/watchlist" />
      <Because n={1} kind="poster" />
      <TopRow title="Top TV Shows" type="Series" />
      <SeerrRow title="Coming to Theaters" k="upcoming-movies" fn={() => seerr.upcomingMovies()} href="/explore/upcoming-movies" />
      <SeerrRow title="Trending" k="trending" fn={() => seerr.trending()} href="/explore/trending" />
      <Because n={2} />
      <RequestsRow title="Requests" />
    </>
  );
}

function PrimeHome() {
  const { movies, shows } = useLibs();
  const resume = useResume();
  const nextUp = useNextUp();
  const list = useList();
  return (
    <>
      <MediaBar />
      <ItemsRow title="Continue watching" items={merge(resume.data?.Items, nextUp.data?.Items)} resume />
      <TopRow title={`Top 10 on ${SERVER}`} type="Movie" />
      <HolidayRows />
      {movies && <LatestRow lib={movies} title="Recently added movies" />}
      {shows && <LatestRow lib={shows} title="Recently added TV" />}
      <Because n={0} />
      <ItemsRow title="My Stuff" items={list.data?.Items} href="/watchlist" />
      <TopRow title="Top 10 TV shows" type="Series" />
      <Because n={1} />
      <SeerrRow title="Coming soon" k="upcoming-movies" fn={() => seerr.upcomingMovies()} landscape href="/explore/upcoming-movies" />
      <SeerrRow title="Popular movies" k="movies" fn={() => seerr.movies()} landscape href="/explore/movies" />
      <Because n={2} />
      <RequestsRow title="Your requests" />
    </>
  );
}

export function Home() {
  const theme = useTheme();
  return (
    <div className="page page--home">
      {theme === 'netflix' ? <NetflixHome /> : theme === 'apple' ? <AppleHome /> : theme === 'prime' ? <PrimeHome /> : <VigHome />}
    </div>
  );
}
