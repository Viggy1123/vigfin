import { memo } from 'react';
import { Link } from 'react-router-dom';
import { episodeLabel, landscapeArt, posterImage, yearRange, type Item } from '../api/jellyfin';
import { tmdbImg, titleOf, yearOf, MediaStatus, type SeerrResult } from '../api/seerr';
import { Img } from './Img';
import { openItemMenu } from '../lib/itemMenu';
import { previewEnter, previewLeave } from '../lib/hoverPreview';
import { IStar } from './Icons';

export function itemHref(it: Item) {
  if (it.Type === 'CollectionFolder' || it.Type === 'UserView') return `/library/${it.Id}`;
  if (it.Type === 'BoxSet') return `/collection/${it.Id}`;
  return `/item/${it.Id}`;
}

function openMenu(e: React.MouseEvent, it: Item, context?: 'resume') {
  e.preventDefault();
  e.stopPropagation();
  const isBtn = (e.target as HTMLElement).closest('.card__more');
  const r = isBtn ? (e.target as HTMLElement).closest('.card__more')!.getBoundingClientRect() : null;
  openItemMenu({ item: it, x: r ? r.right - 220 : e.clientX, y: r ? r.bottom + 6 : e.clientY, context });
}

function More({ it, context }: { it: Item; context?: 'resume' }) {
  return (
    <button className="card__more" tabIndex={-1} aria-label="More" onClick={(e) => openMenu(e, it, context)}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <circle cx="12" cy="5" r="2" />
        <circle cx="12" cy="12" r="2" />
        <circle cx="12" cy="19" r="2" />
      </svg>
    </button>
  );
}

function Badges({ it }: { it: Item }) {
  const unplayed = it.UserData?.UnplayedItemCount;
  return (
    <>
      {it.UserData?.Played ? <span className="badge badge--tl badge--played">✓</span> : unplayed ? <span className="badge badge--tr">{unplayed > 99 ? '99+' : unplayed}</span> : null}
      <div className="badges-br">
        {it.CriticRating ? <span className="badge">🍅 {it.CriticRating}%</span> : null}
        {it.CommunityRating ? (
          <span className="badge">
            <IStar /> {it.CommunityRating.toFixed(1)}
          </span>
        ) : null}
      </div>
    </>
  );
}

function Progress({ it }: { it: Item }) {
  const pct = it.UserData?.PlayedPercentage;
  if (!pct || it.UserData?.Played) return null;
  return (
    <div className="progress">
      <div style={{ transform: `scaleX(${Math.min(pct, 100) / 100})` }} />
    </div>
  );
}

export const PosterCard = memo(function PosterCard({ it }: { it: Item }) {
  const sub = it.Type === 'Episode' ? `${it.SeriesName ?? ''}` : yearRange(it);
  return (
    <Link
      to={itemHref(it)}
      className="card card--poster"
      onContextMenu={(e) => openMenu(e, it)}
      onMouseEnter={(e) => previewEnter(it, e.currentTarget.firstElementChild as HTMLElement)}
      onMouseLeave={previewLeave}
    >
      <div className="card__art">
        <Img src={posterImage(it, 360)} alt="" />
        <More it={it} />
        <Badges it={it} />
        <Progress it={it} />
      </div>
      <div className="card__title">{it.Name}</div>
      <div className="card__sub">{sub}</div>
    </Link>
  );
});

export const LandscapeCard = memo(function LandscapeCard({ it, context }: { it: Item; context?: 'resume' }) {
  const title = it.Type === 'Episode' ? it.SeriesName ?? it.Name : it.Name;
  const left = it.UserData?.PlaybackPositionTicks && it.RunTimeTicks ? Math.max(1, Math.round((it.RunTimeTicks - it.UserData.PlaybackPositionTicks) / 600_000_000)) : 0;
  const sub = it.Type === 'Episode' ? `${episodeLabel(it)} · ${it.Name}` : left ? `${left} min left` : yearRange(it);
  const art = landscapeArt(it, 560);
  return (
    <Link
      to={itemHref(it)}
      className="card card--land"
      onContextMenu={(e) => openMenu(e, it, context)}
      onMouseEnter={(e) => previewEnter(it, e.currentTarget.firstElementChild as HTMLElement, context)}
      onMouseLeave={previewLeave}
    >
      <div className="card__art">
        <Img src={art.src} alt="" />
        <More it={it} context={context} />
        {art.logo && <img className="card__logo" src={art.logo} alt="" loading="lazy" decoding="async" />}
        <Badges it={it} />
        <Progress it={it} />
      </div>
      <div className="card__title">{title}</div>
      <div className="card__sub">{sub}</div>
    </Link>
  );
});

export const SeerrCard = memo(function SeerrCard({ r, landscape = false, toServer = false }: { r: SeerrResult; landscape?: boolean; toServer?: boolean }) {
  const status = r.mediaInfo?.status;
  const available = status === MediaStatus.AVAILABLE || status === MediaStatus.PARTIALLY_AVAILABLE;
  const requested = status === MediaStatus.PENDING || status === MediaStatus.PROCESSING;
  // toServer: titles already on the server open their Jellyfin page directly
  const jf = toServer && available ? r.mediaInfo?.jellyfinMediaId : null;
  return (
    <Link to={jf ? `/item/${jf}` : `/discover/${r.mediaType}/${r.id}`} className={`card ${landscape ? 'card--land' : 'card--poster'}`}>
      <div className="card__art">
        <Img src={landscape ? tmdbImg(r.backdropPath, 'w780') : tmdbImg(r.posterPath, 'w342')} alt="" />
        {landscape && <span className="card__titleart">{titleOf(r)}</span>}
        <span className={`pill pill--${r.mediaType}`}>{r.mediaType === 'tv' ? 'SERIES' : 'MOVIE'}</span>
        {available ? <span className="badge badge--tr badge--ok">✓</span> : requested ? <span className="badge badge--tr badge--pending">⏳</span> : null}
        {r.voteAverage ? (
          <span className="badge badge--br">
            <IStar /> {r.voteAverage.toFixed(1)}
          </span>
        ) : null}
      </div>
      <div className="card__title">{titleOf(r)}</div>
      <div className="card__sub">{yearOf(r)}</div>
    </Link>
  );
});

/** A TMDB collection (franchise), e.g. "Home Alone Collection", opening its request page. */
export const SeerrCollectionCard = memo(function SeerrCollectionCard({ c }: { c: { id: number; name: string; posterPath?: string | null } }) {
  return (
    <Link to={`/discover/collection/${c.id}`} className="card card--poster">
      <div className="card__art">
        <Img src={tmdbImg(c.posterPath, 'w342')} alt="" />
        <span className="pill pill--collection">COLLECTION</span>
      </div>
      <div className="card__title">{c.name}</div>
    </Link>
  );
});

/** Ranked row item: big number beside a poster (Top 10 rows). */
export const RankCard = memo(function RankCard({ it, rank }: { it: Item; rank: number }) {
  return (
    <Link
      to={itemHref(it)}
      className="card card--rank"
      onContextMenu={(e) => openMenu(e, it)}
      onMouseEnter={(e) => previewEnter(it, e.currentTarget.querySelector('.card__art') as HTMLElement)}
      onMouseLeave={previewLeave}
    >
      <span className="rank__n" aria-hidden>
        {rank}
      </span>
      <div className="card__art">
        <Img src={posterImage(it, 300)} alt="" />
      </div>
      <div className="rank__text">
        <div className="card__title">
          <b className="rank__inline">{rank}</b> {it.Name}
        </div>
        <div className="card__sub">{yearRange(it)}</div>
      </div>
    </Link>
  );
});
