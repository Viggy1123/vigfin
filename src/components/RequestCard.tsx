import { memo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { seerr, tmdbImg, titleOf, yearOf, requestStatusLabel, MediaStatus, type SeerrRequest } from '../api/seerr';
import { Img } from './Img';
import { IStar } from './Icons';

/** A request only carries the TMDB id, so each card fetches (and caches) its own details. */
export const RequestCard = memo(function RequestCard({ req, showUser }: { req: SeerrRequest; showUser?: boolean }) {
  const type = req.media.mediaType ?? req.type;
  const d = useQuery({
    queryKey: ['seerr', type, req.media.tmdbId],
    queryFn: () => (type === 'tv' ? seerr.tvShow(req.media.tmdbId) : seerr.movie(req.media.tmdbId)),
    staleTime: 60 * 60_000,
  });
  const available = req.media.status === MediaStatus.AVAILABLE || req.media.status === MediaStatus.PARTIALLY_AVAILABLE;
  const href = available && req.media.jellyfinMediaId ? `/item/${req.media.jellyfinMediaId}` : `/discover/${type}/${req.media.tmdbId}`;
  return (
    <Link to={href} className="card card--land">
      <div className="card__art">
        <Img src={tmdbImg(d.data?.backdropPath, 'w780')} alt="" />
        <span className={`badge badge--tr ${available ? 'badge--ok' : 'badge--pending'}`}>{available ? '✓' : requestStatusLabel(req.status)}</span>
        {d.data?.voteAverage ? (
          <span className="badge badge--br">
            <IStar /> {d.data.voteAverage.toFixed(1)}
          </span>
        ) : null}
      </div>
      <div className="card__title">{d.data ? titleOf(d.data) : ' '}</div>
      <div className="card__sub">
        {d.data ? yearOf(d.data) : ''}
        {showUser && req.requestedBy ? ` · ${req.requestedBy.displayName ?? req.requestedBy.jellyfinUsername ?? ''}` : ''}
      </div>
    </Link>
  );
});
