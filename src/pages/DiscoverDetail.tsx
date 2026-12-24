import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { seerr, statusLabel, tmdbImg, titleOf, yearOf, MediaStatus } from '../api/seerr';
import { IPlay, IStar } from '../components/Icons';
import { Img } from '../components/Img';
import { ProvidersBox } from '../components/Providers';
import { ErrorState, Spinner } from '../components/Status';
import { SeerrConnect, useSeerrUser } from '../lib/useSeerr';
import { hasKeys } from '../lib/input';
import { SeasonPicker, seasonStates } from '../components/SeasonPicker';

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
  const [picking, setPicking] = useState(false);
  const req = useMutation({
    mutationFn: (seasons?: number[]) => seerr.request(tv ? 'tv' : 'movie', Number(id), seasons),
    onSuccess: () => {
      setPicking(false);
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
  const states = tv ? seasonStates(d) : new Map();
  const seasonList = (d.seasons ?? []).filter((s) => s.seasonNumber > 0);
  // shows can still take requests for seasons that are not on the server or requested yet
  const moreSeasons = tv && (d.seasons ?? []).some((s) => !states.has(s.seasonNumber));
  const trailer = d.relatedVideos?.find((v) => v.site === 'YouTube' && v.type === 'Trailer');

  return (
    <div className={`detail ${d.backdropPath ? 'detail--art' : ''}`}>
      <div className="detail__backdrop" aria-hidden>
        <Img src={tmdbImg(d.backdropPath, 'w1280')} eager />
      </div>
      <div className="detail__body">
        <div className="detail__poster">
          <Img src={tmdbImg(d.posterPath, 'w500')} eager name={titleOf(d)} />
        </div>
        <div className="detail__info">
          <h1 className="detail__title">{titleOf(d)}</h1>
          <div className="meta">
            {yearOf(d) && <span>{yearOf(d)}</span>}
            {d.runtime ? <span>{Math.floor(d.runtime / 60) ? `${Math.floor(d.runtime / 60)}h ` : ''}{d.runtime % 60}m</span> : null}
            {tv && d.numberOfSeasons ? <span>{d.numberOfSeasons} season{d.numberOfSeasons > 1 ? 's' : ''}</span> : null}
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
              <button className="btn btn--play" onClick={() => nav(`/item/${jfId}`)} autoFocus={hasKeys}>
                <IPlay /> Watch now
              </button>
            ) : (pending || req.isSuccess) && !moreSeasons ? (
              <button className="btn" disabled>
                Requested
              </button>
            ) : tv ? null : (
              <button className="btn btn--grad" onClick={() => req.mutate(undefined)} disabled={req.isPending} autoFocus={hasKeys}>
                {req.isPending ? 'Requesting...' : 'Request'}
              </button>
            )}
            {tv && moreSeasons && (
              <button className="btn btn--grad" onClick={() => setPicking(true)} autoFocus={hasKeys && !(available && jfId)}>
                {states.size ? 'Request more seasons' : 'Request'}
              </button>
            )}
            {trailer && (
              <a className="btn" href={`https://www.youtube.com/watch?v=${trailer.key}`} target="_blank" rel="noreferrer">
                Trailer
              </a>
            )}
          </div>
          {req.isError && <p className="error">Request failed. You may not have permission, or it already exists.</p>}
          {d.collection && (
            <Link className="collink" to={`/discover/collection/${d.collection.id}`}>
              Part of the <b>{d.collection.name}</b> ›
            </Link>
          )}
          {d.tagline && <p className="tagline">{d.tagline}</p>}
          {tv && seasonList.length > 0 && (
            <div className="sp__summary">
              {seasonList.map((s) => {
                const st = states.get(s.seasonNumber);
                return (
                  <span key={s.seasonNumber} className={`sp__pill ${st ? `sp__pill--${st}` : ''}`} title={st ?? 'Not requested'}>
                    S{s.seasonNumber} <small>{s.episodeCount} ep</small>
                  </span>
                );
              })}
            </div>
          )}
          {d.overview && <p className="overview">{d.overview}</p>}
          <ProvidersBox details={d} />
          {picking && <SeasonPicker details={d} busy={req.isPending} onClose={() => setPicking(false)} onSubmit={(seasons) => req.mutate(seasons)} />}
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
