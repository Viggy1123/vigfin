import { memo } from 'react';
import { Link } from 'react-router-dom';
import { episodeLabel, landscapeArt, posterImage, yearRange, type Item } from '../api/jellyfin';
import { tmdbImg, titleOf, yearOf, MediaStatus, type SeerrResult } from '../api/seerr';
import { Img } from './Img';
import { IStar } from './Icons';

export function itemHref(it: Item) {
  if (it.Type === 'CollectionFolder' || it.Type === 'UserView') return `/library/${it.Id}`;
  if (it.Type === 'BoxSet') return `/collection/${it.Id}`;
  return `/item/${it.Id}`;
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
    <Link to={itemHref(it)} className="card card--poster">
      <div className="card__art">
        <Img src={posterImage(it, 360)} alt="" />
        <Badges it={it} />
        <Progress it={it} />
      </div>
      <div className="card__title">{it.Name}</div>
      <div className="card__sub">{sub}</div>
    </Link>
  );
});

export const LandscapeCard = memo(function LandscapeCard({ it }: { it: Item }) {
  const title = it.Type === 'Episode' ? it.SeriesName ?? it.Name : it.Name;
  const sub = it.Type === 'Episode' ? `${episodeLabel(it)} · ${it.Name}` : yearRange(it);
  const art = landscapeArt(it, 560);
  return (
    <Link to={itemHref(it)} className="card card--land">
      <div className="card__art">
        <Img src={art.src} alt="" />
        {art.logo && <img className="card__logo" src={art.logo} alt="" loading="lazy" decoding="async" />}
        <Badges it={it} />
        <Progress it={it} />
      </div>
      <div className="card__title">{title}</div>
      <div className="card__sub">{sub}</div>
    </Link>
  );
});

export const SeerrCard = memo(function SeerrCard({ r, landscape = false }: { r: SeerrResult; landscape?: boolean }) {
  const status = r.mediaInfo?.status;
  const available = status === MediaStatus.AVAILABLE || status === MediaStatus.PARTIALLY_AVAILABLE;
  const requested = status === MediaStatus.PENDING || status === MediaStatus.PROCESSING;
  return (
    <Link to={`/discover/${r.mediaType}/${r.id}`} className={`card ${landscape ? 'card--land' : 'card--poster'}`}>
      <div className="card__art">
        <Img src={landscape ? tmdbImg(r.backdropPath, 'w780') : tmdbImg(r.posterPath, 'w342')} alt="" />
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
