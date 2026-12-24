import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, backdropImage, episodeLabel, logoImage, runtime, yearRange, type Item } from '../../api/jellyfin';
import { smart } from '../../api/smart';
import { seerr, titleOf, tmdbImg, yearOf } from '../../api/seerr';
import Trailer from '../../components/Trailer';
import { useTrailersOn } from '../../lib/trailers';
import { useSeerrUser } from '../../lib/useSeerr';
import { settle, useAutoFocus } from '../focus';
import { Backdrop, ItemCard, Logo, RequestableCard, Row, Spinner, type Focused } from '../ui';

function ItemsRow({ id, title, items, kind = 'land', loading, onFocus }: { id: string; title: string; items?: Item[]; kind?: 'land' | 'poster'; loading?: boolean; onFocus: (f: Focused) => void }) {
  if (!loading && !items?.length) return null;
  return (
    <Row id={id} title={title} kind={kind} loading={loading}>
      {items?.map((it) => <ItemCard key={it.Id} it={it} kind={kind} fid={`${id}:${it.Id}`} onFocus={onFocus} />)}
    </Row>
  );
}
function Latest({ lib, onFocus }: { lib: Item; onFocus: (f: Focused) => void }) {
  const q = useQuery({ queryKey: ['latest', lib.Id], queryFn: () => api.latest(lib.Id) });
  return <ItemsRow id={`latest-${lib.Id}`} title={`Recently Added ${lib.Name}`} items={q.data} loading={q.isLoading} kind="poster" onFocus={onFocus} />;
}

/** The title's trailer in place of the big picture, without sound, once focus has stayed on a card for a while. */
function HeroTrailer({ item }: { item: Item }) {
  const [now, setNow] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setNow(true), 2500);
    return () => window.clearTimeout(t);
  }, []);
  return now ? (
    <div className="hero__bg hero__trailer">
      <Trailer item={item} bare />
    </div>
  ) : null;
}

/** Big picture and details of whatever card has focus. */
export function Hero({ f, trailers }: { f: Focused | null; trailers?: boolean }) {
  const it = f?.item;
  const r = f?.seerr;
  const bg = it ? backdropImage(it, 1920) : tmdbImg(r?.backdropPath, 'w1280');
  const logo = it && logoImage(it, 640);
  const title = it ? (it.Type === 'Episode' ? (it.SeriesName ?? it.Name) : it.Name) : r ? titleOf(r) : '';
  const meta = it
    ? [it.Type === 'Episode' && `${episodeLabel(it)} ${it.Name}`, it.CommunityRating && `★ ${it.CommunityRating.toFixed(1)}`, yearRange(it), it.OfficialRating, it.Type !== 'Series' && runtime(it.RunTimeTicks), it.Genres?.slice(0, 2).join(', ')]
    : r
      ? [r.mediaType === 'tv' ? 'Series' : 'Movie', yearOf(r), r.voteAverage && `★ ${r.voteAverage.toFixed(1)}`]
      : [];
  return (
    <div className="hero">
      <Backdrop src={bg} className="hero__bg" />
      {trailers && it && <HeroTrailer key={it.Id} item={it} />}
      <div className="hero__shade" />
      <div className="hero__text">
        <Logo className="hero__logo" src={logo || undefined}>
          <h1>{title}</h1>
        </Logo>
        <p className="meta">{meta.filter(Boolean).join('  ·  ')}</p>
        <p className="over">{it?.Overview ?? r?.overview}</p>
      </div>
    </div>
  );
}

/** Follow focus, but only after it rests, so running along a row does not load a picture per card. */
export function useRestingFocus() {
  const [f, setF] = useState<Focused | null>(null);
  const t = useRef(0);
  const has = useRef(false);
  const onFocus = useCallback((n: Focused) => {
    window.clearTimeout(t.current);
    if (!has.current) {
      has.current = true;
      setF(n);
    } else t.current = window.setTimeout(() => setF(n), 260);
  }, []);
  useEffect(() => () => window.clearTimeout(t.current), []);
  return [f, onFocus] as const;
}

export function Home() {
  const [f, onFocus] = useRestingFocus();
  const views = useQuery({ queryKey: ['views'], queryFn: api.views, staleTime: 10 * 60_000 });
  const resume = useQuery({ queryKey: ['resume'], queryFn: () => api.resume() });
  const next = useQuery({ queryKey: ['nextup'], queryFn: () => api.nextUp() });
  const list = useQuery({
    queryKey: ['watchlist', 'row'],
    queryFn: () => api.rowItems({ filters: 'Likes', includeItemTypes: 'Movie,Series', sortBy: 'DateCreated', sortOrder: 'Descending' }),
  });
  const me = useSeerrUser();
  const trending = useQuery({ queryKey: ['seerr', 'discover', 'trending'], queryFn: () => seerr.trending(), enabled: !!me.data, staleTime: 30 * 60_000 });
  const libs = views.data?.Items.filter((v) => v.CollectionType === 'movies' || v.CollectionType === 'tvshows') ?? [];
  const ready = !views.isLoading && !resume.isLoading && !next.isLoading;
  // worked out by the server, so it takes a moment: everything else is there first
  const because = useQuery({ queryKey: ['watched', 'because'], queryFn: smart.because, enabled: ready, staleTime: 5 * 60_000, retry: false });
  const trailers = useTrailersOn();
  useAutoFocus(ready);
  useLayoutEffect(settle, [because.data]);
  if (!ready) return <Spinner />;
  if (views.error)
    return (
      <div className="note" data-row>
        <p>Can't reach the server.</p>
        <button className="btn" onClick={() => location.reload()}>
          Try again
        </button>
      </div>
    );
  return (
    <>
      <Hero f={f} trailers={trailers} />
      <div className="rows">
        <div data-scroll="top" className="scroller">
          <ItemsRow id="resume" title="Continue Watching" items={resume.data?.Items} onFocus={onFocus} />
          <ItemsRow id="next" title="Next Up" items={next.data?.Items} onFocus={onFocus} />
          {libs.map((l) => (
            <Latest key={l.Id} lib={l} onFocus={onFocus} />
          ))}
          {because.data?.map((r) => <ItemsRow key={r.title} id={`because-${r.title}`} title={r.title} items={r.items} onFocus={onFocus} />)}
          <ItemsRow id="list" title="Watchlist" items={list.data?.Items} kind="poster" onFocus={onFocus} />
          {!!trending.data && (
            <Row id="trending" title="Trending, ready to request" kind="poster">
              {trending.data.results
                .filter((r) => r.mediaType !== 'person')
                .map((r) => (
                  <RequestableCard key={r.mediaType + r.id} r={r} fid={`trending:${r.mediaType}${r.id}`} onFocus={onFocus} />
                ))}
            </Row>
          )}
        </div>
      </div>
    </>
  );
}
