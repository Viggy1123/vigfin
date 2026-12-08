import { useQuery } from '@tanstack/react-query';
import { api, type Item } from '../api/jellyfin';
import { seerr } from '../api/seerr';
import { LandscapeCard, PosterCard, SeerrCard } from '../components/Cards';
import { useTheme } from '../lib/theme';
import { RequestCard } from '../components/RequestCard';
import { MediaBar } from '../components/MediaBar';
import { Row } from '../components/Row';
import { useSeerrUser } from '../lib/useSeerr';

function LatestRow({ lib }: { lib: Item }) {
  const q = useQuery({ queryKey: ['latest', lib.Id], queryFn: () => api.latest(lib.Id) });
  // Apple TV style uses tall poster art; the others use wide title art
  const posters = useTheme() === 'apple';
  if (q.data && !q.data.length) return null;
  return (
    <Row title={`Recently Added ${lib.Name}`} href={`/library/${lib.Id}`} kind={posters ? 'poster' : 'land'} loading={q.isLoading}>
      {q.data?.map((it) => (posters ? <PosterCard key={it.Id} it={it} /> : <LandscapeCard key={it.Id} it={it} />))}
    </Row>
  );
}

function SeerrRows() {
  const me = useSeerrUser();
  const enabled = !!me.data;
  const reqs = useQuery({ queryKey: ['seerr', 'requests', me.data?.id], queryFn: () => seerr.requests(me.data!.id, 20), enabled });
  const movies = useQuery({ queryKey: ['seerr', 'discover', 'movies'], queryFn: () => seerr.movies(), enabled, staleTime: 30 * 60_000 });
  const tv = useQuery({ queryKey: ['seerr', 'discover', 'tv'], queryFn: () => seerr.tv(), enabled, staleTime: 30 * 60_000 });
  if (!enabled) return null;
  return (
    <>
      {!!reqs.data?.results.length && (
        <Row title="My Requests" href="/requests" kind="land">
          {reqs.data.results.map((r) => (
            <RequestCard key={r.id} req={r} />
          ))}
        </Row>
      )}
      <Row title="Discover Movies" href="/discover/movie" loading={movies.isLoading}>
        {movies.data?.results.map((r) => <SeerrCard key={r.id} r={r} />)}
      </Row>
      <Row title="Discover TV Shows" href="/discover/tv" loading={tv.isLoading}>
        {tv.data?.results.map((r) => <SeerrCard key={r.id} r={r} />)}
      </Row>
    </>
  );
}

export function Home() {
  const views = useQuery({ queryKey: ['views'], queryFn: api.views, staleTime: 10 * 60_000 });
  const resume = useQuery({ queryKey: ['resume'], queryFn: () => api.resume() });
  const nextUp = useQuery({ queryKey: ['nextup'], queryFn: () => api.nextUp() });
  const libs = (views.data?.Items ?? []).filter((v) => v.CollectionType === 'movies' || v.CollectionType === 'tvshows');

  return (
    <div className="page page--home">
      <MediaBar />
      {!!resume.data?.Items.length && (
        <Row title="Continue Watching" kind="land">
          {resume.data.Items.map((it) => (
            <LandscapeCard key={it.Id} it={it} context="resume" />
          ))}
        </Row>
      )}
      {!!nextUp.data?.Items.length && (
        <Row title="Next Up" kind="land">
          {nextUp.data.Items.map((it) => (
            <LandscapeCard key={it.Id} it={it} />
          ))}
        </Row>
      )}
      {libs.map((l) => (
        <LatestRow key={l.Id} lib={l} />
      ))}
      <SeerrRows />
    </div>
  );
}
