import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { seerr, tmdbImg, titleOf, MediaStatus, type SeerrResult } from '../api/seerr';
import { api } from '../api/jellyfin';
import { SeerrCard } from '../components/Cards';
import { Img } from '../components/Img';
import { ErrorState, Spinner } from '../components/Status';
import { SeerrConnect, useSeerrUser } from '../lib/useSeerr';
import { hasKeys } from '../lib/input';

/** Statuses that mean a movie is already on the server or on its way. */
const HANDLED: number[] = [MediaStatus.AVAILABLE, MediaStatus.PARTIALLY_AVAILABLE, MediaStatus.PENDING, MediaStatus.PROCESSING];
const released = (r: SeerrResult) => !!r.releaseDate && r.releaseDate <= new Date().toISOString().slice(0, 10);

/** A movie collection (franchise): every part, with one button to request all that are missing. */
export default function DiscoverCollection() {
  const { id = '' } = useParams();
  const me = useSeerrUser();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['seerr', 'collection', Number(id)], queryFn: () => seerr.collection(id), enabled: !!me.data, staleTime: 10 * 60_000 });
  // on-server status straight from Jellyfin (by TMDB id), so it doesn't wait for Seerr's sync
  const lib = useQuery({ queryKey: ['jf', 'movieTmdbIndex'], queryFn: api.movieTmdbIndex, staleTime: 60_000 });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ ok: number; failed: number } | null>(null);

  if (me.isLoading || q.isLoading) return <Spinner full />;
  if (!me.data) return <div className="page"><SeerrConnect /></div>;
  if (q.error || !q.data) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const c = q.data;
  const parts = [...c.parts]
    .sort((a, b) => (a.releaseDate || '9999').localeCompare(b.releaseDate || '9999'))
    .map((p) => {
      const jfId = lib.data?.get(p.id);
      return jfId ? { ...p, mediaInfo: { ...(p.mediaInfo ?? { id: 0, tmdbId: p.id }), status: MediaStatus.AVAILABLE, jellyfinMediaId: jfId } } : p;
    });
  const unreleased = parts.filter((p) => !released(p) && !HANDLED.includes(p.mediaInfo?.status ?? 0));
  const missing = parts.filter((p) => !HANDLED.includes(p.mediaInfo?.status ?? 0) && released(p));
  const have = parts.filter((p) => p.mediaInfo?.status === MediaStatus.AVAILABLE || p.mediaInfo?.status === MediaStatus.PARTIALLY_AVAILABLE).length;

  // Seerr has no "request collection" call: its own app requests each movie, so do the same
  const requestAll = async () => {
    setBusy(true);
    let ok = 0;
    let failed = 0;
    for (const p of missing) {
      try {
        await seerr.request('movie', p.id);
        ok++;
      } catch {
        failed++;
      }
    }
    setBusy(false);
    setDone({ ok, failed });
    qc.invalidateQueries({ queryKey: ['seerr'] });
  };

  return (
    <div className={`detail ${c.backdropPath ? 'detail--art' : ''}`}>
      <div className="detail__backdrop" aria-hidden>
        <Img src={tmdbImg(c.backdropPath, 'w1280')} eager />
      </div>
      <div className="detail__body">
        <div className="detail__poster">
          <Img src={tmdbImg(c.posterPath, 'w500')} eager name={c.name} />
        </div>
        <div className="detail__info">
          <h1 className="detail__title">{c.name}</h1>
          <div className="meta">
            <span>{parts.length} movies</span>
            {have > 0 && <span className="meta__status ok">{have === parts.length ? 'All on the server' : `${have} on the server`}</span>}
          </div>
          <div className="actions">
            {missing.length > 0 && !done ? (
              <button className="btn btn--grad" onClick={requestAll} disabled={busy} autoFocus={hasKeys}>
                {busy ? 'Requesting...' : missing.length === parts.length ? `Request all ${missing.length} movies` : `Request ${missing.length} missing movie${missing.length > 1 ? 's' : ''}`}
              </button>
            ) : (
              <button className="btn" disabled>
                {done ? `Requested ${done.ok} movie${done.ok === 1 ? '' : 's'}` : have === parts.length ? 'Collection complete' : 'Everything requested'}
              </button>
            )}
          </div>
          {unreleased.length > 0 && (
            <p className="search__none coll__soon">
              {unreleased.map((p) => titleOf(p)).join(', ')} {unreleased.length > 1 ? "aren't" : "isn't"} out yet, so {unreleased.length > 1 ? 'they' : 'it'} can't be requested.
            </p>
          )}
          {done?.failed ? <p className="error">{done.failed} request{done.failed > 1 ? 's' : ''} failed. You may not have permission, or it already exists.</p> : null}
          {c.overview && <p className="overview">{c.overview}</p>}
        </div>
      </div>
      <div className="page collection__parts">
        <h2 className="hol__h">Movies in this collection</h2>
        <div className="cgrid">
          {parts.map((p) => (
            <SeerrCard key={p.id} r={{ ...p, mediaType: 'movie' }} toServer />
          ))}
        </div>
      </div>
    </div>
  );
}
