import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, backdropImage, endsAt, episodeLabel, imageUrl, logoImage, posterImage, runtime, yearRange, TICKS_PER_SEC, type Item, type UserData } from '../api/jellyfin';
import { LandscapeCard, PosterCard } from '../components/Cards';
import { BCheck, IBookmark, ICheck, IHeart, IPlay, IStar } from '../components/Icons';
import { Img } from '../components/Img';
import { PartyStart } from '../components/PartyStart';
import { LibraryProviders } from '../components/Providers';
import { Row } from '../components/Row';
import { ErrorState, Spinner } from '../components/Status';
import { refreshUserData } from '../lib/refresh';
import { hasKeys } from '../lib/input';
import { showMessage } from '../lib/remote';
import { useTheme } from '../lib/theme';
import { StyledDetail } from './StyledDetail';

export function fmtSize(bytes?: number) {
  if (!bytes) return '';
  const gb = bytes / 1024 ** 3;
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`;
}

export function useUserDataToggle(item: Item) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (kind: 'fav' | 'played' | 'watch') => {
      const u = item.UserData ?? {};
      if (kind === 'fav') return api.setFavorite(item.Id, !u.IsFavorite);
      if (kind === 'played') return api.setPlayed(item.Id, !u.Played);
      return api.setLiked(item.Id, !u.Likes);
    },
    onSuccess: (ud: UserData) => {
      qc.setQueryData<Item>(['item', item.Id], (old) => (old ? { ...old, UserData: { ...old.UserData, ...ud } } : old));
      refreshUserData(qc);
    },
    onError: () => showMessage(undefined, "That couldn't be saved. Try again in a moment.", 4000),
  });
}

function Actions({ item, playId, resumeTicks }: { item: Item; playId?: string; resumeTicks?: number }) {
  const nav = useNavigate();
  const toggle = useUserDataToggle(item);
  const u = item.UserData ?? {};
  const resume = !!resumeTicks && resumeTicks > 0;
  return (
    <div className="actions">
      {playId && (
        <button className="btn btn--play" onClick={() => nav(`/play/${playId}${resume ? `?t=${resumeTicks}` : ''}`)} autoFocus={hasKeys}>
          <IPlay /> {resume ? `Resume ${Math.floor(resumeTicks! / TICKS_PER_SEC / 60)}m` : 'Play'}
        </button>
      )}
      {resume && playId && (
        <button className="btn" onClick={() => nav(`/play/${playId}`)}>
          From start
        </button>
      )}
      <PartyStart item={playId} className="iconbtn iconbtn--lg" />
      <button className="iconbtn iconbtn--lg" title={u.Played ? 'Mark unwatched' : 'Mark watched'} onClick={() => toggle.mutate('played')}>
        <ICheck on={u.Played} />
      </button>
      <button className="iconbtn iconbtn--lg" title="Favorite" onClick={() => toggle.mutate('fav')}>
        <IHeart on={u.IsFavorite} />
      </button>
      <button className="iconbtn iconbtn--lg" title="Watchlist" onClick={() => toggle.mutate('watch')}>
        <IBookmark on={!!u.Likes} />
      </button>
    </div>
  );
}

export function MediaInfo({ item }: { item: Item }) {
  const src = item.MediaSources?.[0];
  if (!src) return null;
  const v = src.MediaStreams?.find((s) => s.Type === 'Video');
  const a = src.MediaStreams?.find((s) => s.Type === 'Audio' && s.IsDefault) ?? src.MediaStreams?.find((s) => s.Type === 'Audio');
  const subs = src.MediaStreams?.filter((s) => s.Type === 'Subtitle') ?? [];
  return (
    <div className="mediainfo">
      {v && (
        <div className="mi">
          <span className="mi__k">Video</span>
          <span className="mi__v">{v.DisplayTitle}</span>
        </div>
      )}
      {a && (
        <div className="mi">
          <span className="mi__k">Audio</span>
          <span className="mi__v">{a.DisplayTitle}</span>
        </div>
      )}
      {!!subs.length && (
        <div className="mi">
          <span className="mi__k">Subtitles</span>
          <span className="mi__v">{subs.length === 1 ? subs[0].DisplayTitle : `${subs.length} tracks`}</span>
        </div>
      )}
    </div>
  );
}

export function Credits({ item }: { item: Item }) {
  const people = item.People ?? [];
  const groups: [string, string[]][] = [
    ['Directors', people.filter((p) => p.Type === 'Director').map((p) => p.Name)],
    ['Writers', people.filter((p) => p.Type === 'Writer').map((p) => p.Name)],
    ['Studios', (item.Studios ?? []).map((s) => s.Name)],
    ['Genres', item.Genres ?? []],
  ];
  const shown = groups.filter(([, v]) => v.length);
  if (!shown.length) return null;
  return (
    <div className="credits">
      {shown.map(([k, v]) => (
        <div key={k} className="credits__row">
          <span className="credits__k">{k}</span>
          <div className="chips">
            {v.slice(0, 6).map((n) => (
              <span key={n} className="chip chip--static">
                {n}
              </span>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function Cast({ item }: { item: Item }) {
  const cast = (item.People ?? []).filter((p) => p.Type === 'Actor' || p.Type === 'GuestStar').slice(0, 30);
  if (!cast.length) return null;
  return (
    <Row title="Cast & Crew">
      {cast.map((p) => (
        <Link key={p.Id + p.Role} to={`/item/${p.Id}`} className="card card--person">
          <div className="card__art">
            <Img src={p.PrimaryImageTag ? imageUrl(p.Id, 'Primary', { tag: p.PrimaryImageTag, width: 240 }) : undefined} name={p.Name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('')} />
          </div>
          <div className="card__title">{p.Name}</div>
          <div className="card__sub">{p.Role}</div>
        </Link>
      ))}
    </Row>
  );
}

function Seasons({ series }: { series: Item }) {
  const seasons = useQuery({ queryKey: ['seasons', series.Id], queryFn: () => api.seasons(series.Id) });
  const [sel, setSel] = useState<string>();
  const list = seasons.data?.Items ?? [];
  const current = sel ?? list.find((s) => !s.UserData?.Played && (s.IndexNumber ?? 0) > 0)?.Id ?? list[0]?.Id;
  const eps = useQuery({ queryKey: ['episodes', series.Id, current], queryFn: () => api.episodes(series.Id, current!), enabled: !!current });
  if (!list.length) return null;
  return (
    <section className="seasons">
      <div className="tabs">
        {list.map((s) => (
          <button key={s.Id} className={`tab ${s.Id === current ? 'tab--on' : ''}`} onClick={() => setSel(s.Id)}>
            {s.Name}
          </button>
        ))}
      </div>
      {eps.isLoading ? (
        <Spinner />
      ) : (
        <div className="episodes">
          {eps.data?.Items.map((e) => (
            <Link key={e.Id} to={`/play/${e.Id}${e.UserData?.PlaybackPositionTicks ? `?t=${e.UserData.PlaybackPositionTicks}` : ''}`} className="episode">
              <div className="episode__art">
                <Img src={e.ImageTags?.Primary ? imageUrl(e.Id, 'Primary', { tag: e.ImageTags.Primary, width: 420 }) : undefined} />
                {e.UserData?.Played && <span className="badge badge--tl badge--played"><BCheck /></span>}
                {!!e.UserData?.PlayedPercentage && !e.UserData.Played && (
                  <div className="progress">
                    <div style={{ transform: `scaleX(${e.UserData.PlayedPercentage / 100})` }} />
                  </div>
                )}
                <span className="episode__play">
                  <IPlay />
                </span>
              </div>
              <div className="episode__text">
                <div className="episode__title">
                  {e.IndexNumber}. {e.Name}
                </div>
                <div className="episode__meta">{runtime(e.RunTimeTicks)}</div>
                <p className="episode__overview">{e.Overview}</p>
              </div>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

function Bio({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <p className={`overview person__bio ${open ? 'open' : ''}`}>{text}</p>
      {text.length > 280 && (
        <button className="pm__link" onClick={() => setOpen(!open)}>
          {open ? 'Show less' : 'Read more'}
        </button>
      )}
    </>
  );
}

function PersonPage({ item }: { item: Item }) {
  const credits = useQuery({ queryKey: ['person', item.Id], queryFn: () => api.personItems(item.Id) });
  return (
    <div className="page">
      <div className="person">
        <div className="person__img">
          <Img src={posterImage(item, 400)} />
        </div>
        <div className="person__info">
          <h1>{item.Name}</h1>
          {item.Overview && <Bio text={item.Overview} />}
        </div>
      </div>
      {!!credits.data?.Items.length && (
        <Row title="In your library">
          {credits.data.Items.map((it) => (
            <PosterCard key={it.Id} it={it} />
          ))}
        </Row>
      )}
    </div>
  );
}

export default function ItemPage() {
  const { id = '' } = useParams();
  const theme = useTheme();
  const q = useQuery({ queryKey: ['item', id], queryFn: () => api.item(id) });
  const item = q.data;
  const isSeries = item?.Type === 'Series';
  const nextUp = useQuery({ queryKey: ['nextup', 'series', id], queryFn: () => api.startEpisode(id), enabled: isSeries });
  const [failedLogo, setFailedLogo] = useState('');
  const similar = useQuery({ queryKey: ['similar', id], queryFn: () => api.similar(id), enabled: item?.Type === 'Movie' || isSeries });

  useEffect(() => {
    if (item) document.title = item.Name;
    return () => {
      document.title = "Vig's Server";
    };
  }, [item]);

  if (q.isLoading) return <Spinner full />;
  if (q.error || !item) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  if (item.Type === 'BoxSet') return <Navigate to={`/collection/${item.Id}`} replace />;
  if (item.Type === 'Season' && item.SeriesId) return <Navigate to={`/item/${item.SeriesId}`} replace />;
  if (item.Type === 'CollectionFolder') return <Navigate to={`/library/${item.Id}`} replace />;
  if (item.Type === 'Person') return <PersonPage item={item} />;

  const next = nextUp.data ?? undefined;
  const playId = isSeries ? next?.Id : item.Id;
  const resumeTicks = isSeries ? next?.UserData?.PlaybackPositionTicks : item.UserData?.PlaybackPositionTicks;
  // Episodes: use the show's poster in the poster frame (an episode's own image is a wide still that
  // gets cropped oddly). Without a show poster, show the still uncropped at 16:9.
  const isEpisode = item.Type === 'Episode';
  const epPoster = isEpisode && item.SeriesId && item.SeriesPrimaryImageTag ? imageUrl(item.SeriesId, 'Primary', { tag: item.SeriesPrimaryImageTag, width: 500 }) : undefined;
  const epStill = isEpisode && !epPoster;
  const backdrop = backdropImage(item, 1600);
  const logo = logoImage(item, 700);
  const logoFailed = failedLogo === id;
  const setLogoFailed = () => setFailedLogo(id);
  const lang = item.MediaSources?.[0]?.MediaStreams?.find((s) => s.Type === 'Audio' && s.IsDefault)?.Language;
  if (theme !== 'vig' && theme !== 'disney') return <StyledDetail key={id} theme={theme} item={item} next={next} playId={playId} resumeTicks={resumeTicks} similar={similar.data?.Items ?? []} />;

  return (
    <div className={`detail ${backdrop ? 'detail--art' : ''}`}>
      <div className="detail__backdrop" aria-hidden>
        {backdrop && <Img src={backdrop} eager />}
      </div>
      <div className="detail__body">
        <div className={`detail__poster ${epStill ? 'detail__poster--still' : ''}`}>
          <Img src={epPoster ?? posterImage(item, 500)} eager name={item.Name} />
        </div>
        <div className="detail__info">
          {item.Type === 'Episode' ? (
            <>
              {logo && !logoFailed ? (
                <Link to={`/item/${item.SeriesId}`} title={item.SeriesName}>
                  <img className="detail__logo detail__logo--series" src={logo} alt={item.SeriesName} decoding="async" onError={setLogoFailed} />
                </Link>
              ) : (
                <Link to={`/item/${item.SeriesId}`} className="detail__series">
                  {item.SeriesName}
                </Link>
              )}
              <div className="detail__eplabel">{episodeLabel(item)}</div>
              <h1 className="detail__title detail__title--ep">{item.Name}</h1>
            </>
          ) : logo && !logoFailed ? (
            <img className="detail__logo" src={logo} alt={item.Name} decoding="async" onError={setLogoFailed} />
          ) : (
            <h1 className="detail__title">{item.Name}</h1>
          )}
          <div className="meta">
            {yearRange(item) && <span>{yearRange(item)}</span>}
            {!!item.RunTimeTicks && <span>{runtime(item.RunTimeTicks)}</span>}
            {item.OfficialRating && <span className="meta__rating">{item.OfficialRating}</span>}
            {item.CommunityRating ? (
              <span className="meta__star">
                <IStar /> {item.CommunityRating.toFixed(1)}
              </span>
            ) : null}
            {item.CriticRating ? <span>🍅 {item.CriticRating}%</span> : null}
            {!!item.RunTimeTicks && item.Type !== 'Series' && <span>Ends at {endsAt(item.RunTimeTicks, item.UserData?.PlaybackPositionTicks)}</span>}
            {item.MediaSources?.[0]?.Size ? <span>{fmtSize(item.MediaSources[0].Size)}</span> : null}
            {lang && <span>{lang.toUpperCase()}</span>}
          </div>
          <Actions item={item} playId={playId} resumeTicks={resumeTicks} />
          {isSeries && next && (
            <p className="detail__next">
              Next up: {episodeLabel(next)} {next.Name}
            </p>
          )}
          {item.Taglines?.[0] && <p className="tagline">{item.Taglines[0]}</p>}
          {item.Overview && <p className="overview">{item.Overview}</p>}
          {(item.Type === 'Movie' || isSeries) && <LibraryProviders tmdbId={item.ProviderIds?.Tmdb} type={isSeries ? 'tv' : 'movie'} />}
          <MediaInfo item={item} />
          <Credits item={item} />
        </div>
      </div>
      <div className="detail__rows">
        {isSeries && <Seasons key={id} series={item} />}
        <Cast item={item} />
        {!!similar.data?.Items.length && (
          <Row title="More Like This" kind={isSeries ? 'land' : 'poster'}>
            {similar.data.Items.map((it) => (isSeries ? <LandscapeCard key={it.Id} it={it} /> : <PosterCard key={it.Id} it={it} />))}
          </Row>
        )}
      </div>
    </div>
  );
}
