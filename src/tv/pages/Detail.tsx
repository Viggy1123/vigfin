import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, backdropImage, endsAt, episodeLabel, imageUrl, logoImage, runtime, yearRange, type Item } from '../../api/jellyfin';
import { useUserDataToggle } from '../../pages/ItemPage';
import { useAutoFocus } from '../focus';
import { addToQueue, control, useParty } from '../../lib/party';
import { showMessage } from '../../lib/remote';
import { usePartyStart } from '../../lib/usePartyStart';
import { BCheck, ICheck, IEye, IHeart, IParty, IPlay, IPlus } from '../../components/Icons';
import { TrailerScreen } from '../TrailerScreen';
import { trailersOf } from '../../lib/trailers';
import { ItemCard, Logo, Pic, Row, Spinner } from '../ui';

export default function Detail() {
  const { id = '' } = useParams();
  const q = useQuery({ queryKey: ['item', id], queryFn: () => api.item(id) });
  const isSeries = q.data?.Type === 'Series';
  const next = useQuery({ queryKey: ['nextup', id], queryFn: () => api.nextUpFor(id), enabled: isSeries });
  if (q.error) return <p className="note">Could not load this title.</p>;
  if (!q.data || (isSeries && next.isLoading)) return <Spinner />;
  return <Body item={q.data} next={next.data?.Items[0]} />;
}

function Body({ item, next }: { item: Item; next?: Item }) {
  const nav = useNavigate();
  const toggle = useUserDataToggle(item);
  const party = usePartyStart();
  const { status, state } = useParty();
  const inParty = status !== 'off';
  const lobby = inParty && !state.item;
  const u = item.UserData ?? {};
  const series = item.Type === 'Series';
  const seriesId = series ? item.Id : item.Type === 'Episode' ? item.SeriesId : undefined;
  const target = series ? next : item;
  const at = target?.UserData?.PlaybackPositionTicks;
  const similar = useQuery({ queryKey: ['similar', item.Id], queryFn: () => api.similar(item.Id) });
  const seasons = useQuery({ queryKey: ['seasons', seriesId], queryFn: () => api.seasons(seriesId!), enabled: !!seriesId });
  // the button only shows when there is something to play
  const trailer = useQuery({ queryKey: ['trailer', seriesId ?? item.Id], queryFn: () => trailersOf(item), staleTime: 60 * 60_000, retry: false });
  const [watching, setWatching] = useState(false);
  const [picked, setPicked] = useState<string>();
  const list = seasons.data?.Items ?? [];
  const season = picked ?? (series ? next?.SeasonId : item.SeasonId) ?? list.find((s) => (s.IndexNumber ?? 0) > 0)?.Id ?? list[0]?.Id;
  const eps = useQuery({ queryKey: ['episodes', seriesId, season], queryFn: () => api.episodes(seriesId!, season!), enabled: !!seriesId && !!season });
  // a show nobody has started has no "next up": start at the first episode
  const playable = target ?? eps.data?.Items[0];
  const logo = logoImage(item, 700);
  useAutoFocus();
  const play = (it: Item, from?: number) => nav(`/play/${it.Id}${from ? `?t=${from}` : ''}`);
  const actors = (item.People ?? []).filter((p) => p.Type === 'Actor' || p.Type === 'GuestStar').slice(0, 20);
  const cast = actors.slice(0, 5).map((p) => p.Name);
  return (
    <div className="detail">
      <Pic src={backdropImage(item, 1920)} className="detail__bg" />
      <div className="detail__shade" />
      <div className="view view--full">
        <div data-scroll="center" className="scroller">
          <div className="detail__top" data-row>
            <Logo className="hero__logo" src={logo}>
              <h1>{item.SeriesName ?? item.Name}</h1>
            </Logo>
            {item.Type === 'Episode' && (
              <h3>
                {episodeLabel(item)} {item.Name}
              </h3>
            )}
            <p className="meta">
              {[
                item.CommunityRating && `★ ${item.CommunityRating.toFixed(1)}`,
                yearRange(item),
                item.OfficialRating,
                !series && runtime(item.RunTimeTicks),
                !series && item.RunTimeTicks && `Ends at ${endsAt(item.RunTimeTicks, at)}`,
                item.Genres?.slice(0, 3).join(', '),
              ]
                .filter(Boolean)
                .join('  ·  ')}
            </p>
            <p className="over">{item.Overview}</p>
            {!!cast.length && <p className="cast">{cast.join(', ')}</p>}
            <div className="acts">
              {playable && (
                <button className="btn btn--play" data-autofocus data-fid="act:play" onClick={() => play(playable, at)}>
                  <IPlay />
                  {at ? 'Resume' : 'Play'} {series ? episodeLabel(playable) : ''}
                </button>
              )}
              {playable && !!at && (
                <button className="btn" onClick={() => play(playable)}>
                  From start
                </button>
              )}
              {playable && (
                <button className="btn" onClick={() => (lobby ? control({ t: 'item', item: playable.Id, from: '' }) : inParty ? (addToQueue([playable.Id]), showMessage(undefined, 'Added to what the party watches next', 3000)) : void party.start(playable.Id))}>
                  <IParty />
                  {lobby ? 'Watch with party' : inParty ? 'Add to party' : 'Watch party'}
                </button>
              )}
              {!!trailer.data?.length && (
                <button className="btn" onClick={() => setWatching(true)}>
                  Trailer
                </button>
              )}
              <button className={`btn ${u.Likes ? 'btn--on' : ''}`} onClick={() => toggle.mutate('watch')}>
                {u.Likes ? <ICheck /> : <IPlus />}
                Watchlist
              </button>
              <button className={`btn ${u.IsFavorite ? 'btn--on' : ''}`} onClick={() => toggle.mutate('fav')}>
                <IHeart on={u.IsFavorite} />
                Favorite
              </button>
              <button className={`btn ${u.Played ? 'btn--on' : ''}`} onClick={() => toggle.mutate('played')}>
                <IEye on={u.Played} />
                {u.Played ? 'Watched' : 'Mark watched'}
              </button>
            </div>
          </div>
          {list.length > 1 && (
            <div className="seasons" data-row data-remember>
              <div data-track className="track">
                {list.map((s) => (
                  <button key={s.Id} className={`btn btn--s ${s.Id === season ? 'btn--on' : ''}`} data-current={s.Id === season ? '' : undefined} onClick={() => setPicked(s.Id)}>
                    {s.Name}
                  </button>
                ))}
              </div>
            </div>
          )}
          {seriesId && (
            <Row key={season} id="eps" title={list.length > 1 ? 'Episodes' : (list[0]?.Name ?? 'Episodes')} kind="land" loading={eps.isLoading}>
              {eps.data?.Items.map((e) => (
                <button key={e.Id} className="card card--land" data-fid={`eps:${e.Id}`} data-current={e.Id === (series ? next?.Id : item.Id) ? '' : undefined} onClick={() => play(e, e.UserData?.PlaybackPositionTicks)}>
                  <span className="card__art">
                    <Pic src={e.ImageTags?.Primary ? imageUrl(e.Id, 'Primary', { tag: e.ImageTags.Primary, width: 480 }) : undefined} name={e.Name} />
                    {e.UserData?.Played && <i className="tick"><BCheck /></i>}
                    {!e.UserData?.Played && !!e.UserData?.PlayedPercentage && (
                      <span className="bar">
                        <span style={{ transform: `scaleX(${e.UserData.PlayedPercentage / 100})` }} />
                      </span>
                    )}
                  </span>
                  <span className="card__t">
                    {e.IndexNumber !== undefined && `${e.IndexNumber}. `}
                    {e.Name}
                  </span>
                  <span className="card__s">{runtime(e.RunTimeTicks)}</span>
                </button>
              ))}
            </Row>
          )}
          {!!actors.length && (
            <Row id="cast" title="Cast" kind="poster">
              {actors.map((p) => (
                <button key={p.Id + p.Role} className="card card--poster" data-fid={`cast:${p.Id}`} onClick={() => nav(`/person/${p.Id}`)}>
                  <span className="card__art">
                    <Pic src={p.PrimaryImageTag ? imageUrl(p.Id, 'Primary', { tag: p.PrimaryImageTag, width: 340 }) : undefined} name={p.Name} />
                  </span>
                  <span className="card__t">{p.Name}</span>
                  <span className="card__s">{p.Role}</span>
                </button>
              ))}
            </Row>
          )}
          {!!similar.data?.Items.length && (
            <Row id="similar" title="More Like This" kind="poster">
              {similar.data.Items.map((s) => (
                <ItemCard key={s.Id} it={s} kind="poster" fid={`similar:${s.Id}`} />
              ))}
            </Row>
          )}
        </div>
      </div>
      {watching && <TrailerScreen ids={trailer.data!} onClose={() => setWatching(false)} />}
    </div>
  );
}
