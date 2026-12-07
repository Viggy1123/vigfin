import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { seerr, statusLabel, tmdbImg, titleOf, yearOf, MediaStatus } from '../api/seerr';
import { IPlay, IStar } from '../components/Icons';
import { Img } from '../components/Img';
import { ProvidersBox } from '../components/Providers';
import { ErrorState, Spinner } from '../components/Status';
import { SeerrConnect, useSeerrUser } from '../lib/useSeerr';

export default function DiscoverDetail() {
  const { type = 'movie', id = '' } = useParams();
  const tv = type === 'tv';
  const nav = useNavigate();
  const qc = useQueryClient();
  const me = useSeerrUser();
  const q = useQuery({
    queryKey: ['seerr', type, Number(id)],
    queryFn: () => (tv ? seerr.tvShow(id) : seerr.movie(id)),
    enabled: !!me.data,
    staleTime: 10 * 60_000,
  });
  const req = useMutation({
    mutationFn: () => seerr.request(tv ? 'tv' : 'movie', Number(id), 'all'),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['seerr'] });
    },
  });

  if (me.isLoading || q.isLoading) return <Spinner full />;
  if (!me.data) return <div className="page"><SeerrConnect /></div>;
  if (q.error || !q.data) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const d = q.data;
  const status = d.mediaInfo?.status;
  const jfId = d.mediaInfo?.jellyfinMediaId;
  const available = status === MediaStatus.AVAILABLE || status === MediaStatus.PARTIALLY_AVAILABLE;
  const pending = status === MediaStatus.PENDING || status === MediaStatus.PROCESSING;
  const trailer = d.relatedVideos?.find((v) => v.site === 'YouTube' && v.type === 'Trailer');

  return (
    <div className="detail">
      <div className="detail__backdrop" aria-hidden>
        <Img src={tmdbImg(d.backdropPath, 'w1280')} eager />
      </div>
      <div className="detail__body">
        <div className="detail__poster">
          <Img src={tmdbImg(d.posterPath, 'w500')} eager />
        </div>
        <div className="detail__info">
          <h1 className="detail__title">{titleOf(d)}</h1>
          <div className="meta">
            {yearOf(d) && <span>{yearOf(d)}</span>}
            {d.runtime ? <span>{Math.floor(d.runtime / 60) ? `${Math.floor(d.runtime / 60)}h ` : ''}{d.runtime % 60}m</span> : null}
            {tv && d.numberOfSeasons ? <span>{d.numberOfSeasons} seasons</span> : null}
            {d.voteAverage ? (
              <span className="meta__star">
                <IStar /> {d.voteAverage.toFixed(1)}
              </span>
            ) : null}
            {d.genres?.slice(0, 3).map((g) => <span key={g.id}>{g.name}</span>)}
            {statusLabel(status) && <span className={`meta__status ${available ? 'ok' : ''}`}>{statusLabel(status)}</span>}
          </div>
          <div className="actions">
            {available && jfId ? (
              <button className="btn btn--play" onClick={() => nav(`/item/${jfId}`)} autoFocus>
                <IPlay /> Watch now
              </button>
            ) : pending || req.isSuccess ? (
              <button className="btn" disabled>
                Requested
              </button>
            ) : (
              <button className="btn btn--grad" onClick={() => req.mutate()} disabled={req.isPending} autoFocus>
                {req.isPending ? 'Requesting...' : tv ? 'Request all seasons' : 'Request'}
              </button>
            )}
            {trailer && (
              <a className="btn" href={`https://www.youtube.com/watch?v=${trailer.key}`} target="_blank" rel="noreferrer">
                Trailer
              </a>
            )}
          </div>
          {req.isError && <p className="error">Request failed. You may not have permission, or it already exists.</p>}
          {d.tagline && <p className="tagline">{d.tagline}</p>}
          {d.overview && <p className="overview">{d.overview}</p>}
          <ProvidersBox details={d} />
          {!!d.credits?.cast.length && (
            <div className="credits">
              <div className="credits__row">
                <span className="credits__k">Cast</span>
                <div className="chips">
                  {d.credits.cast.slice(0, 10).map((c) => (
                    <span key={c.id} className="chip chip--static">
                      {c.name}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
