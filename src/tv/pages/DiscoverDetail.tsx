import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MediaStatus, seerr, statusLabel, titleOf, tmdbImg, yearOf } from '../../api/seerr';
import { seasonStates } from '../../components/SeasonPicker';
import { useAutoFocus } from '../focus';
import { TrailerScreen } from '../TrailerScreen';
import { seerrTrailers } from '../../lib/trailers';
import { Menu, Pic, Spinner } from '../ui';

export default function DiscoverDetail() {
  const { type = 'movie', id = '' } = useParams();
  const tv = type === 'tv';
  const nav = useNavigate();
  const qc = useQueryClient();
  const key = ['seerr', type, Number(id)];
  const q = useQuery({ queryKey: key, queryFn: () => (tv ? seerr.tvShow(id) : seerr.movie(id)) });
  const [msg, setMsg] = useState('');
  const [picking, setPicking] = useState(false);
  const [watching, setWatching] = useState(false);
  const d = q.data;
  useAutoFocus(!!d);
  if (q.error) return <p className="note">Could not load this title.</p>;
  if (!d) return <Spinner />;
  const trailers = seerrTrailers(d);
  const s = d.mediaInfo?.status;
  const jf = d.mediaInfo?.jellyfinMediaId;
  const have = (s === MediaStatus.AVAILABLE || s === MediaStatus.PARTIALLY_AVAILABLE) && jf;
  const canAsk = !s || s === MediaStatus.UNKNOWN || s === MediaStatus.DELETED;
  const on = d.watchProviders?.find((w) => w.iso_3166_1 === 'US')?.flatrate?.slice(0, 4).map((p) => p.name) ?? [];
  // shows: one season or everything that isn't here or asked for yet
  const states = tv ? seasonStates(d) : null;
  const open = (d.seasons ?? []).filter((x) => x.seasonNumber > 0 && !states?.has(x.seasonNumber)).map((x) => x.seasonNumber);
  const partly = tv && !canAsk && open.length > 0;
  const ask = async (seasons?: number[]) => {
    setPicking(false);
    setMsg('Requesting…');
    try {
      await seerr.request(tv ? 'tv' : 'movie', Number(id), seasons);
      setMsg('Requested');
      qc.invalidateQueries({ queryKey: key });
    } catch {
      setMsg('The request did not go through.');
    }
  };
  return (
    <div className="detail">
      <Pic src={tmdbImg(d.backdropPath, 'w1280')} className="detail__bg" />
      <div className="detail__shade" />
      <div className="detail__top detail__top--solo" data-row>
        <h1>{titleOf(d)}</h1>
        <p className="meta">
          {[d.voteAverage && `★ ${d.voteAverage.toFixed(1)}`, yearOf(d), d.runtime && `${d.runtime} min`, tv && d.numberOfSeasons && `${d.numberOfSeasons} season${d.numberOfSeasons > 1 ? 's' : ''}`, d.genres?.slice(0, 3).map((g) => g.name).join(', ')]
            .filter(Boolean)
            .join('  ·  ')}
        </p>
        <p className="over">{d.overview}</p>
        {!!on.length && <p className="cast">Streaming on {on.join(', ')}</p>}
        <div className="acts">
          {have && (
            <button className="btn btn--play" data-autofocus onClick={() => nav(`/item/${jf}`)}>
              Watch now
            </button>
          )}
          {(canAsk || partly) && (
            <button className={`btn ${have ? '' : 'btn--play'}`} data-autofocus={have ? undefined : ''} onClick={() => (tv && open.length ? setPicking(true) : ask())}>
              {partly ? 'Request more seasons' : 'Request'}
            </button>
          )}
          {!have && !canAsk && !partly && (
            <button className="btn btn--on" data-autofocus>
              {statusLabel(s)}
            </button>
          )}
          {!!trailers.length && (
            <button className="btn" onClick={() => setWatching(true)}>
              Trailer
            </button>
          )}
          {msg && <span className="acts__msg">{msg}</span>}
        </div>
      </div>
      {watching && <TrailerScreen ids={trailers} onClose={() => setWatching(false)} />}
      {picking && (
        <Menu
          title="Request"
          onClose={() => setPicking(false)}
          options={[
            ...(open.length > 1 ? [{ label: canAsk ? 'All seasons' : `All ${open.length} missing seasons`, pick: () => ask(open) }] : []),
            ...(d.seasons ?? [])
              .filter((x) => open.includes(x.seasonNumber))
              .map((x) => ({ label: `Season ${x.seasonNumber}${x.episodeCount ? ` (${x.episodeCount} episodes)` : ''}`, pick: () => ask([x.seasonNumber]) })),
          ]}
        />
      )}
    </div>
  );
}
