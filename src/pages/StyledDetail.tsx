import { useBack } from '../lib/back';
import { hasKeys } from '../lib/input';
import { useDragScroll } from '../lib/dragScroll';
import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, backdropImage, episodeLabel, imageUrl, landscapeArt, logoImage, runtime, yearRange, TICKS_PER_SEC, type Item } from '../api/jellyfin';
import { seerr, tmdbImg } from '../api/seerr';
import { LandscapeCard, PosterCard } from '../components/Cards';
import { PartyStart } from '../components/PartyStart';
import { BCheck, ICheck, IClose, IEye, IHeart, IMore, IPlay, IPlus, IStar } from '../components/Icons';
import { Img } from '../components/Img';
import { Logo } from '../components/Logo';
import { Row } from '../components/Row';
import { Spinner } from '../components/Status';
import { openItemMenu } from '../lib/itemMenu';
import type { ThemeId } from '../lib/theme';
import { useSeerrUser } from '../lib/useSeerr';
import { Cast, fmtSize, useUserDataToggle } from './ItemPage';

interface Props {
  theme: ThemeId;
  item: Item;
  next?: Item;
  playId?: string;
  resumeTicks?: number;
  similar: Item[];
}

// ---------- shared helpers ----------
function useEpisodes(series: Item) {
  const seasons = useQuery({ queryKey: ['seasons', series.Id], queryFn: () => api.seasons(series.Id), enabled: series.Type === 'Series' });
  const [sel, setSel] = useState<string>();
  const list = seasons.data?.Items ?? [];
  const current = sel ?? list.find((s) => !s.UserData?.Played && (s.IndexNumber ?? 0) > 0)?.Id ?? list[0]?.Id;
  const eps = useQuery({ queryKey: ['episodes', series.Id, current], queryFn: () => api.episodes(series.Id, current!), enabled: !!current });
  return { seasons: list, current, setSel, episodes: eps.data?.Items ?? [], loading: eps.isLoading };
}
const people = (it: Item, type: string) => (it.People ?? []).filter((p) => p.Type === type).map((p) => p.Name);
const actors = (it: Item) => (it.People ?? []).filter((p) => p.Type === 'Actor').map((p) => p.Name);
const minsLeft = (it: Item) => (it.RunTimeTicks && it.UserData?.PlaybackPositionTicks ? Math.max(1, Math.round((it.RunTimeTicks - it.UserData.PlaybackPositionTicks) / TICKS_PER_SEC / 60)) : 0);
function videoBadge(it: Item) {
  const h = it.MediaSources?.[0]?.MediaStreams?.find((s) => s.Type === 'Video')?.Height ?? 0;
  return h >= 2000 ? '4K' : h >= 700 ? 'HD' : '';
}
function langs(it: Item, type: 'Audio' | 'Subtitle') {
  const names = new Set<string>();
  for (const s of it.MediaSources?.[0]?.MediaStreams ?? []) if (s.Type === type) names.add((s.Language ?? s.DisplayTitle ?? '').toUpperCase());
  return [...names].filter(Boolean);
}
function useProviders(item: Item) {
  const me = useSeerrUser();
  const tmdb = item.ProviderIds?.Tmdb;
  const type = item.Type === 'Series' ? 'tv' : 'movie';
  const d = useQuery({
    queryKey: ['seerr', type, Number(tmdb)],
    queryFn: () => (type === 'tv' ? seerr.tvShow(tmdb!) : seerr.movie(tmdb!)),
    enabled: !!tmdb && !!me.data && (item.Type === 'Movie' || item.Type === 'Series'),
    staleTime: 60 * 60_000,
  });
  return d.data?.watchProviders?.find((w) => w.iso_3166_1 === 'US')?.flatrate ?? [];
}
function ProviderLogos({ item }: { item: Item }) {
  const list = useProviders(item);
  if (!list.length) return null;
  return (
    <div className="sd-providers">
      <span>Also streaming on</span>
      {list.slice(0, 6).map((p) => (
        <img key={p.id} src={tmdbImg(p.logoPath, 'w185')} alt={p.name} title={p.name} width={30} height={30} loading="lazy" />
      ))}
    </div>
  );
}
const playHref = (id?: string, t?: number) => (id ? `/play/${id}${t ? `?t=${t}` : ''}` : undefined);

export function StyledDetail(p: Props) {
  if (p.theme === 'netflix') return <NetflixDetail {...p} />;
  if (p.theme === 'apple') return <AppleDetail {...p} />;
  return <PrimeDetail {...p} />;
}

// =====================================================================
// Netflix style: a dimmed page with a centered "preview modal" card.
// =====================================================================
function NetflixDetail({ item, next, playId, resumeTicks, similar }: Props) {
  const nav = useNavigate();
  const leave = useBack();
  const toggle = useUserDataToggle(item);
  const u = item.UserData ?? {};
  const isSeries = item.Type === 'Series';
  const ep = useEpisodes(item);
  const logo = logoImage(item, 700);
  const cast = actors(item);
  const directors = people(item, 'Director');
  const writers = people(item, 'Writer');
  const [castAll, setCastAll] = useState(false);
  const len = isSeries ? (item.ChildCount ? `${item.ChildCount} Season${item.ChildCount > 1 ? 's' : ''}` : '') : runtime(item.RunTimeTicks);
  const vb = videoBadge(item);
  return (
    <div className="nf-detail">
      <div className="nf-modal">
        <button className="nf-close" onClick={leave} aria-label="Close">
          <IClose />
        </button>
        <div className="nf-hero">
          <Img src={backdropImage(item, 1280)} eager />
          <div className="nf-hero__shade" />
          <div className="nf-hero__content">
            <Logo className="nf-hero__logo" src={logo} alt={item.Name}><h1 className="nf-hero__title">{item.Name}</h1></Logo>
            <div className="nf-hero__buttons">
              {playId && (
                <button className="btn btn--play nf-playbtn" onClick={() => nav(playHref(playId, resumeTicks)!)} autoFocus={hasKeys}>
                  <IPlay /> {resumeTicks ? 'Resume' : 'Play'}
                </button>
              )}
              <PartyStart item={playId} className="hp__circle" />
              <button className="hp__circle" title={u.Likes ? 'Remove from My List' : 'Add to My List'} onClick={() => toggle.mutate('watch')}>
                {u.Likes ? <ICheck /> : <IPlus />}
              </button>
              <button className={`hp__circle ${u.IsFavorite ? 'on' : ''}`} title="Favorite" onClick={() => toggle.mutate('fav')}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill={u.IsFavorite ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden>
                  <path d="M7 11v9H4v-9h3Zm0 0 4-8a2.5 2.5 0 0 1 2.5 2.5V9h5.2a2 2 0 0 1 2 2.3l-1.2 7a2 2 0 0 1-2 1.7H7" />
                </svg>
              </button>
              <button className="hp__circle" title={u.Played ? 'Mark unwatched' : 'Mark watched'} onClick={() => toggle.mutate('played')}>
                <IEye on={u.Played} />
              </button>
            </div>
          </div>
        </div>
        <div className="nf-info">
          <div className="nf-info__left">
            <div className="nf-meta">
              {item.CommunityRating ? <span className="nf-match">{Math.round(item.CommunityRating * 10)}% Rating</span> : null}
              <span>{yearRange(item)}</span>
              {len && <span>{len}</span>}
              {vb && <span className="nf-box">{vb}</span>}
              {u.Played && <span className="nf-watched">Watched</span>}
            </div>
            <div className="nf-meta">
              {item.OfficialRating && <span className="nf-box">{item.OfficialRating}</span>}
              {item.Genres?.slice(0, 3).join(', ')}
            </div>
            {isSeries && next && (
              <p className="nf-next">
                <b>{episodeLabel(next)} "{next.Name}"</b>
              </p>
            )}
            <p className="nf-overview">{item.Overview}</p>
          </div>
          <div className="nf-info__right">
            {!!cast.length && (
              <p>
                <span>Cast: </span>
                {cast.slice(0, 3).join(', ')}
                {cast.length > 3 && ', '}
                {cast.length > 3 && (
                  <a href="#about" onClick={() => setCastAll(true)}>
                    <i>more</i>
                  </a>
                )}
              </p>
            )}
            {!!item.Genres?.length && (
              <p>
                <span>Genres: </span>
                {item.Genres.join(', ')}
              </p>
            )}
            {!!directors.length && (
              <p>
                <span>{isSeries ? 'Creators' : 'Director'}: </span>
                {directors.slice(0, 2).join(', ')}
              </p>
            )}
            <ProviderLogos item={item} />
          </div>
        </div>

        {isSeries && (
          <section className="nf-episodes">
            <div className="nf-episodes__head">
              <h3>Episodes</h3>
              {ep.seasons.length > 1 ? (
                <select value={ep.current} onChange={(e) => ep.setSel(e.target.value)} aria-label="Season">
                  {ep.seasons.map((s) => (
                    <option key={s.Id} value={s.Id}>
                      {s.Name}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="nf-season1">{ep.seasons[0]?.Name}</span>
              )}
            </div>
            {ep.loading ? (
              <Spinner />
            ) : (
              ep.episodes.map((e) => (
                <Link key={e.Id} to={playHref(e.Id, e.UserData?.PlaybackPositionTicks)!} className={`nf-ep ${next?.Id === e.Id ? 'nf-ep--current' : ''}`}>
                  <span className="nf-ep__n">{e.IndexNumber}</span>
                  <div className="nf-ep__img">
                    <Img src={e.ImageTags?.Primary ? imageUrl(e.Id, 'Primary', { tag: e.ImageTags.Primary, width: 300 }) : undefined} />
                    <span className="nf-ep__play">
                      <IPlay />
                    </span>
                    {!!e.UserData?.PlayedPercentage && (
                      <div className="progress">
                        <div style={{ transform: `scaleX(${e.UserData.Played ? 1 : e.UserData.PlayedPercentage / 100})` }} />
                      </div>
                    )}
                  </div>
                  <div className="nf-ep__text">
                    <div className="nf-ep__row">
                      <b>{e.Name}</b>
                      <span>{runtime(e.RunTimeTicks)}</span>
                    </div>
                    <p>{e.Overview}</p>
                  </div>
                </Link>
              ))
            )}
          </section>
        )}

        {!!similar.length && (
          <section className="nf-more">
            <h3>More Like This</h3>
            <div className="nf-more__grid">
              {similar.slice(0, 12).map((s) => {
                const art = landscapeArt(s, 480);
                return (
                  <Link key={s.Id} to={`/item/${s.Id}`} className="nf-more__card">
                    <div className="nf-more__img">
                      <Img src={art.src} />
                      <Logo className="card__logo" src={art.logo} lazy>{!/\/Images\/Thumb/.test(art.src ?? '') && <span className="card__titleart">{s.Name}</span>}</Logo>
                      {!!s.RunTimeTicks && s.Type === 'Movie' ? <span className="nf-more__dur">{runtime(s.RunTimeTicks)}</span> : null}
                    </div>
                    <div className="nf-more__body">
                      <div className="nf-meta">
                        {s.CommunityRating ? <span className="nf-match">{Math.round(s.CommunityRating * 10)}% Rating</span> : null}
                        <span>{s.ProductionYear}</span>
                      </div>
                      <p>{s.Overview ?? s.Name}</p>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        <section className="nf-about" id="about">
          <h3>
            About <b>{item.Name}</b>
          </h3>
          {!!directors.length && (
            <p>
              <span>{isSeries ? 'Creators' : 'Director'}: </span>
              {directors.join(', ')}
            </p>
          )}
          {!!cast.length && (
            <p>
              <span>Cast: </span>
              {(castAll ? cast : cast.slice(0, 12)).join(', ')}
            </p>
          )}
          {!!writers.length && (
            <p>
              <span>Writer: </span>
              {writers.join(', ')}
            </p>
          )}
          {!!item.Genres?.length && (
            <p>
              <span>Genres: </span>
              {item.Genres.join(', ')}
            </p>
          )}
          {item.OfficialRating && (
            <p>
              <span>Maturity rating: </span>
              <span className="nf-box">{item.OfficialRating}</span>
            </p>
          )}
          {item.MediaSources?.[0]?.Size ? (
            <p>
              <span>File: </span>
              {fmtSize(item.MediaSources[0].Size)}
            </p>
          ) : null}
        </section>
      </div>
    </div>
  );
}

// =====================================================================
// Apple TV style: full-bleed hero, pill buttons, sectioned page below.
// =====================================================================
function AppleDetail({ item, next, playId, resumeTicks, similar }: Props) {
  const nav = useNavigate();
  const epTrack = useRef<HTMLDivElement>(null);
  const toggle = useUserDataToggle(item);
  const u = item.UserData ?? {};
  const isSeries = item.Type === 'Series';
  const ep = useEpisodes(item);
  useDragScroll(epTrack, `${ep.loading}${ep.current}`);
  const logo = logoImage(item, 800);
  const [more, setMore] = useState(false);
  const directors = people(item, 'Director');
  const vb = videoBadge(item);
  const audio = langs(item, 'Audio');
  const subs = langs(item, 'Subtitle');
  const line = [item.Genres?.[0], yearRange(item), isSeries ? (item.ChildCount ? `${item.ChildCount} Season${item.ChildCount > 1 ? 's' : ''}` : '') : runtime(item.RunTimeTicks)].filter(Boolean).join(' · ');
  return (
    <div className="ap-detail">
      <div className="ap-hero">
        <Img src={backdropImage(item, 1920)} eager />
        <div className="ap-hero__shade" />
        <div className="ap-hero__content">
          <Logo className="ap-hero__logo" src={logo} alt={item.Name}><h1 className="ap-hero__title">{item.Name}</h1></Logo>
          <div className="ap-hero__row">
            {playId && (
              <button className="btn btn--play ap-play" onClick={() => nav(playHref(playId, resumeTicks)!)} autoFocus={hasKeys}>
                <IPlay /> {resumeTicks ? 'Resume' : isSeries && next ? `Play ${episodeLabel(next).replace(':', ', ')}` : 'Play'}
              </button>
            )}
            <PartyStart item={playId} className="mb-circle" />
            <button className="mb-circle" title={u.Likes ? 'Remove from Up Next' : 'Add to Up Next'} onClick={() => toggle.mutate('watch')}>
              {u.Likes ? <ICheck /> : <IPlus />}
            </button>
            <button className="mb-circle" title="Favorite" onClick={() => toggle.mutate('fav')}>
              <IHeart on={u.IsFavorite} />
            </button>
            <button
              className="mb-circle"
              title="More"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                openItemMenu({ item, x: r.left, y: r.bottom + 8 });
              }}
            >
              <IMore />
            </button>
          </div>
          <div className="ap-hero__text">
            <p className={`ap-overview ${more ? 'open' : ''}`}>
              {item.Overview}{' '}
              {!more && (item.Overview?.length ?? 0) > 160 && (
                <button className="ap-more" onClick={() => setMore(true)}>
                  MORE
                </button>
              )}
            </p>
            <div className="ap-line">{line}</div>
            <div className="ap-badges">
              {item.OfficialRating && <span>{item.OfficialRating}</span>}
              {vb && <span>{vb}</span>}
              {!!subs.length && <span>CC</span>}
              {item.CommunityRating ? (
                <span className="ap-star">
                  <IStar /> {item.CommunityRating.toFixed(1)}
                </span>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      <div className="ap-sections">
        {isSeries && (
          <section>
            <div className="ap-seasons">
              {ep.seasons.map((s) => (
                <button key={s.Id} className={s.Id === ep.current ? 'on' : ''} onClick={() => ep.setSel(s.Id)}>
                  {s.Name}
                </button>
              ))}
            </div>
            {ep.loading ? (
              <Spinner />
            ) : (
              <div className="row__track ap-eps" ref={epTrack}>
                {ep.episodes.map((e) => (
                  <Link key={e.Id} to={playHref(e.Id, e.UserData?.PlaybackPositionTicks)!} className="ap-ep">
                    <div className="ap-ep__img">
                      <Img src={e.ImageTags?.Primary ? imageUrl(e.Id, 'Primary', { tag: e.ImageTags.Primary, width: 560 }) : undefined} />
                      {!!e.UserData?.PlayedPercentage && !e.UserData.Played && (
                        <div className="progress">
                          <div style={{ transform: `scaleX(${e.UserData.PlayedPercentage / 100})` }} />
                        </div>
                      )}
                    </div>
                    <div className="ap-ep__label">
                      EPISODE {e.IndexNumber}
                      {e.UserData?.Played ? ' · WATCHED' : minsLeft(e) ? ` · ${minsLeft(e)} MIN LEFT` : ''}
                    </div>
                    <div className="ap-ep__title">{e.Name}</div>
                    <p className="ap-ep__ov">{e.Overview}</p>
                    <div className="ap-ep__dur">{runtime(e.RunTimeTicks)}</div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}
        <Cast item={item} />
        {!!similar.length && (
          <Row title="Related" kind="poster">
            {similar.map((s) => (
              <PosterCard key={s.Id} it={s} />
            ))}
          </Row>
        )}
        <section className="ap-info">
          <h2>Information</h2>
          <div className="ap-info__grid">
            <div>
              <h4>{isSeries ? 'Show' : 'Movie'}</h4>
              <p>{item.Name}</p>
            </div>
            {!!item.Studios?.length && (
              <div>
                <h4>Studio</h4>
                <p>{item.Studios.map((s) => s.Name).join(', ')}</p>
              </div>
            )}
            {item.PremiereDate && (
              <div>
                <h4>Released</h4>
                <p>{new Date(item.PremiereDate).getFullYear()}</p>
              </div>
            )}
            {!!item.RunTimeTicks && !isSeries && (
              <div>
                <h4>Run Time</h4>
                <p>{runtime(item.RunTimeTicks)}</p>
              </div>
            )}
            {item.OfficialRating && (
              <div>
                <h4>Rated</h4>
                <p>{item.OfficialRating}</p>
              </div>
            )}
            {!!directors.length && (
              <div>
                <h4>Director</h4>
                <p>{directors.join(', ')}</p>
              </div>
            )}
            {!!audio.length && (
              <div>
                <h4>Audio</h4>
                <p>{audio.join(', ')}</p>
              </div>
            )}
            {!!subs.length && (
              <div>
                <h4>Subtitles</h4>
                <p>{subs.join(', ')}</p>
              </div>
            )}
          </div>
          <ProviderLogos item={item} />
        </section>
      </div>
    </div>
  );
}

// =====================================================================
// Prime Video style: art on the right fading into a left info column,
// blue Play, circular actions, then tabs (Episodes / Related / Details).
// =====================================================================
function PrimeDetail({ item, next, playId, resumeTicks, similar }: Props) {
  const nav = useNavigate();
  const toggle = useUserDataToggle(item);
  const u = item.UserData ?? {};
  const isSeries = item.Type === 'Series';
  const ep = useEpisodes(item);
  const logo = logoImage(item, 700);
  const [tab, setTab] = useState<'episodes' | 'related' | 'details'>(isSeries ? 'episodes' : 'related');
  const vb = videoBadge(item);
  const audio = langs(item, 'Audio');
  const subs = langs(item, 'Subtitle');
  const left = isSeries ? (next ? minsLeft(next) : 0) : minsLeft(item);
  return (
    <div className="pv-detail">
      <div className="pv-hero">
        <div className="pv-hero__art">
          <Img src={backdropImage(item, 1920)} eager />
        </div>
        <div className="pv-hero__shade" />
        <div className="pv-hero__content">
          <Logo className="pv-hero__logo" src={logo} alt={item.Name}><h1 className="pv-hero__title">{item.Name}</h1></Logo>
          {isSeries && ep.seasons.length > 0 && <div className="pv-season">{ep.seasons.find((s) => s.Id === ep.current)?.Name}</div>}
          <div className="pv-meta">
            {item.CommunityRating ? (
              <span className="pv-score">
                <IStar /> {item.CommunityRating.toFixed(1)}
              </span>
            ) : null}
            {!isSeries && !!item.RunTimeTicks && <span>{runtime(item.RunTimeTicks)}</span>}
            {!!item.ProductionYear && <span>{item.ProductionYear}</span>}
            {vb && <span className="pv-box">{vb === '4K' ? 'UHD' : vb}</span>}
            {!!subs.length && <span className="pv-box">CC</span>}
            {item.OfficialRating && <span className="pv-box">{item.OfficialRating}</span>}
          </div>
          <p className="pv-overview">{item.Overview}</p>
          <div className="pv-included"><BCheck /> In your library</div>
          <div className="pv-buttons">
            {playId && (
              <button className="pv-play" onClick={() => nav(playHref(playId, resumeTicks)!)} autoFocus={hasKeys}>
                <IPlay />
                <span>
                  {resumeTicks ? 'Resume' : isSeries && next ? `Play ${episodeLabel(next).replace(':', ' ').replace('E', 'E')}` : 'Play'}
                  {left ? <small>{left} min left</small> : null}
                </span>
              </button>
            )}
            <PartyStart item={playId} className="mb-circle" />
            <button className="mb-circle" title={u.Likes ? 'Remove from My Stuff' : 'Add to My Stuff'} onClick={() => toggle.mutate('watch')}>
              {u.Likes ? <ICheck /> : <IPlus />}
            </button>
            <button className="mb-circle" title={u.Played ? 'Mark unwatched' : 'Mark watched'} onClick={() => toggle.mutate('played')}>
              <IEye on={u.Played} />
            </button>
            <button className="mb-circle" title="Favorite" onClick={() => toggle.mutate('fav')}>
              <IHeart on={u.IsFavorite} />
            </button>
            <button
              className="mb-circle"
              title="More"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                openItemMenu({ item, x: r.left, y: r.bottom + 8 });
              }}
            >
              <IMore />
            </button>
          </div>
          <ProviderLogos item={item} />
        </div>
      </div>

      <div className="pv-tabs">
        {isSeries && (
          <button className={tab === 'episodes' ? 'on' : ''} onClick={() => setTab('episodes')}>
            Episodes
          </button>
        )}
        <button className={tab === 'related' ? 'on' : ''} onClick={() => setTab('related')}>
          Related
        </button>
        <button className={tab === 'details' ? 'on' : ''} onClick={() => setTab('details')}>
          More details
        </button>
      </div>

      <div className="pv-tabbody">
        {tab === 'episodes' && isSeries && (
          <>
            {ep.seasons.length > 1 && (
              <select className="pv-select" value={ep.current} onChange={(e) => ep.setSel(e.target.value)} aria-label="Season">
                {ep.seasons.map((s) => (
                  <option key={s.Id} value={s.Id}>
                    {s.Name}
                  </option>
                ))}
              </select>
            )}
            {ep.loading ? (
              <Spinner />
            ) : (
              <div className="pv-eps">
                {ep.episodes.map((e) => (
                  <Link key={e.Id} to={playHref(e.Id, e.UserData?.PlaybackPositionTicks)!} className="pv-ep">
                    <div className="pv-ep__img">
                      <Img src={e.ImageTags?.Primary ? imageUrl(e.Id, 'Primary', { tag: e.ImageTags.Primary, width: 480 }) : undefined} />
                      <span className="pv-ep__play">
                        <IPlay />
                      </span>
                      {!!e.UserData?.PlayedPercentage && (
                        <div className="progress">
                          <div style={{ transform: `scaleX(${e.UserData.Played ? 1 : e.UserData.PlayedPercentage / 100})` }} />
                        </div>
                      )}
                    </div>
                    <div className="pv-ep__text">
                      <b>
                        S{e.ParentIndexNumber} E{e.IndexNumber} - {e.Name}
                      </b>
                      <div className="pv-ep__meta">
                        {e.PremiereDate && <span>{new Date(e.PremiereDate).toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' })}</span>}
                        <span>{runtime(e.RunTimeTicks)}</span>
                        {e.UserData?.Played && <span className="pv-watched">Watched</span>}
                      </div>
                      <p>{e.Overview}</p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </>
        )}
        {tab === 'related' &&
          (similar.length ? (
            <div className="grid grid--land">
              {similar.map((s) => (
                <LandscapeCard key={s.Id} it={s} />
              ))}
            </div>
          ) : (
            <p className="empty">Nothing related in your library yet.</p>
          ))}
        {tab === 'details' && (
          <div className="pv-details">
            {[
              ['Genres', item.Genres?.join(', ')],
              ['Directors', people(item, 'Director').join(', ')],
              ['Writers', people(item, 'Writer').join(', ')],
              ['Starring', actors(item).slice(0, 12).join(', ')],
              ['Studio', item.Studios?.map((s) => s.Name).join(', ')],
              ['Audio languages', audio.join(', ')],
              ['Subtitles', subs.join(', ')],
              ['File size', item.MediaSources?.[0]?.Size ? fmtSize(item.MediaSources[0].Size) : ''],
            ]
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k}>
                  <h4>{k}</h4>
                  <p>{v}</p>
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}
