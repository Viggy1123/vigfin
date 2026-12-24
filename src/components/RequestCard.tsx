import { memo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, landscapeArt } from '../api/jellyfin';
import { seerr, tmdbImg, titleOf, yearOf, requestStatusLabel, MediaStatus, RequestStatus, type SeerrRequest } from '../api/seerr';
import { useNear } from '../lib/useNear';
import { Img } from './Img';
import { Logo } from './Logo';
import { BCheck, IStar } from './Icons';

/** A request only carries the TMDB id, so each card fetches (and caches) its own details. */
export const RequestCard = memo(function RequestCard({ req, showUser }: { req: SeerrRequest; showUser?: boolean }) {
  const [ref, near] = useNear<HTMLAnchorElement>(false, '400px');
  const type = req.media.mediaType ?? req.type;
  const d = useQuery({
    queryKey: ['seerr', type, req.media.tmdbId],
    queryFn: () => (type === 'tv' ? seerr.tvShow(req.media.tmdbId) : seerr.movie(req.media.tmdbId)),
    staleTime: 60 * 60_000,
    enabled: near,
  });
  // Items already in Jellyfin use the same title-art thumbs as the rest of the app.
  const jfId = req.media.jellyfinMediaId ?? undefined;
  const jf = useQuery({ queryKey: ['item', jfId], queryFn: () => api.item(jfId!), enabled: near && !!jfId, staleTime: 10 * 60_000, retry: false });
  const art = jf.data ? landscapeArt(jf.data, 560) : null;
  const available = req.media.status === MediaStatus.AVAILABLE || req.media.status === MediaStatus.PARTIALLY_AVAILABLE;
  const href = available && req.media.jellyfinMediaId ? `/item/${req.media.jellyfinMediaId}` : `/discover/${type}/${req.media.tmdbId}`;
  return (
    <Link ref={ref} to={href} className="card card--land">
      <div className="card__art">
        {art?.src ? (
          <>
            <Img src={art.src} alt="" />
            <Logo className="card__logo" src={art.logo} lazy>{!!d.data && !/\/Images\/Thumb/.test(art.src) && <span className="card__titleart">{titleOf(d.data)}</span>}</Logo>
          </>
        ) : (
          <>
            <Img src={tmdbImg(d.data?.backdropPath, 'w780')} alt="" />
            {d.data && !(jfId && jf.isLoading) && <span className="card__titleart">{titleOf(d.data)}</span>}
          </>
        )}
        <span className={`badge badge--tr ${available ? 'badge--ok badge--dot' : req.status === RequestStatus.DECLINED || req.status === RequestStatus.FAILED ? 'badge--no' : 'badge--pending'}`}>{available ? <BCheck /> : requestStatusLabel(req.status)}</span>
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
