import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, episodeLabel, JF, posterImage, session, yearRange, TICKS_PER_SEC, type Item, type UserData } from '../api/jellyfin';
import { IChevL } from './Icons';
import { openPartySheet } from './PartySheet';
import { Img } from './Img';
import { useBack } from '../lib/back';
import { copyText } from '../lib/clipboard';
import { addToQueue, useParty } from '../lib/party';
import { refreshUserData } from '../lib/refresh';
import { appConfig } from '../lib/config';
import { classicUrl } from '../lib/classic';
import { closeItemMenu, useItemMenu } from '../lib/itemMenu';

type View = 'main' | 'collection' | 'playlist' | 'info' | 'delete';

export function ItemMenu() {
  const m = useItemMenu();
  if (!m) return null;
  return <MenuBody key={m.item.Id + m.x + m.y} item={m.item} x={m.x} y={m.y} resume={m.context === 'resume'} />;
}

function MenuBody({ item, x, y, resume }: { item: Item; x: number; y: number; resume: boolean }) {
  const nav = useNavigate();
  const leave = useBack();
  const qc = useQueryClient();
  const ref = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>('main');
  const [pos, setPos] = useState({ left: x, top: y });
  const [toast, setToast] = useState('');
  const [newName, setNewName] = useState('');
  const me = useQuery({ queryKey: ['me'], queryFn: api.me, staleTime: 60 * 60_000 });
  // full item (card data may lack media sources / user data)
  const full = useQuery({ queryKey: ['item', item.Id], queryFn: () => api.item(item.Id), staleTime: 60_000 });
  const it = full.data ?? item;
  const u = it.UserData ?? {};
  const playable = it.Type === 'Movie' || it.Type === 'Episode' || it.Type === 'Video';
  const isAdmin = !!me.data?.Policy?.IsAdministrator;
  const canDelete = isAdmin || !!me.data?.Policy?.EnableContentDeletion;
  const collections = useQuery({ queryKey: ['collections-list'], queryFn: api.collections, enabled: view === 'collection' });
  const playlists = useQuery({ queryKey: ['playlists-list'], queryFn: api.playlists, enabled: view === 'playlist' });

  // keep the menu on screen
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const left = Math.max(8, Math.min(x, innerWidth - r.width - 8));
    const top = y + r.height > innerHeight - 8 ? Math.max(8, innerHeight - r.height - 8) : y;
    setPos({ left, top });
  }, [x, y, view]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeItemMenu();
    const onScroll = () => closeItemMenu();
    addEventListener('keydown', onKey);
    addEventListener('scroll', onScroll, { passive: true, once: true });
    return () => {
      removeEventListener('keydown', onKey);
      removeEventListener('scroll', onScroll);
    };
  }, []);

  const done = (msg?: string, close = true) => {
    if (msg) setToast(msg);
    refreshUserData(qc);
    if (close) window.setTimeout(closeItemMenu, msg ? 900 : 0);
  };
  const patch = (ud: UserData) => qc.setQueryData<Item>(['item', it.Id], (old) => (old ? { ...old, UserData: { ...old.UserData, ...ud } } : old));
  const run = (fn: () => Promise<unknown>, msg?: string) => () =>
    fn()
      .then((r) => {
        if (r && typeof r === 'object' && 'Played' in (r as object)) patch(r as UserData);
        done(msg);
      })
      .catch(() => setToast('That did not work. You may not have permission.'));

  const inParty = useParty().status === 'on';
  const play = (fromStart = false) => {
    closeItemMenu();
    const t = !fromStart ? u.PlaybackPositionTicks : 0;
    if (playable) nav(`/play/${it.Id}${t ? `?t=${t}` : ''}`);
    else nav(`/item/${it.Id}`);
  };
  const copyUrl = async () => {
    const origin = (await appConfig()).lanOrigin;
    const url = `${origin}${JF}/Videos/${it.Id}/stream?static=true&ApiKey=${session().token}`;
    setToast((await copyText(url)) ? 'Stream URL copied' : "The browser didn't allow copying");
    window.setTimeout(closeItemMenu, 900);
  };
  const download = () => {
    const a = document.createElement('a');
    a.href = `${JF}/Items/${it.Id}/Download?ApiKey=${session().token}`;
    a.download = '';
    document.body.appendChild(a);
    a.click();
    a.remove();
    closeItemMenu();
  };

  const Btn = ({ onClick, children, danger }: { onClick: () => void; children: React.ReactNode; danger?: boolean }) => (
    <button className={`im__item ${danger ? 'im__item--danger' : ''}`} onClick={onClick}>
      {children}
    </button>
  );
  const src = it.MediaSources?.[0];

  return (
    <>
      <div className="im__scrim" onClick={closeItemMenu} onContextMenu={(e) => (e.preventDefault(), closeItemMenu())} />
      <div className="im" ref={ref} style={{ left: pos.left, top: pos.top }} role="menu">
        {toast ? (
          <div className="im__toast">{toast}</div>
        ) : view === 'main' ? (
          <>
            <div className="im__head">
              <div className="im__pic">
                <Img src={posterImage(item, 120)} />
              </div>
              <div>
                <b>{it.Type === 'Episode' ? (it.SeriesName ?? it.Name) : it.Name}</b>
                <small>{it.Type === 'Episode' ? `${episodeLabel(it)} ${it.Name}` : yearRange(it)}</small>
              </div>
            </div>
            <Btn onClick={() => play()}>{u.PlaybackPositionTicks ? `Resume (${Math.floor(u.PlaybackPositionTicks / TICKS_PER_SEC / 60)}m)` : playable ? 'Play' : 'Open'}</Btn>
            {playable && !!u.PlaybackPositionTicks && <Btn onClick={() => play(true)}>Play from start</Btn>}
            {playable && !inParty && <Btn onClick={() => (closeItemMenu(), openPartySheet(it.Id))}>Start a watch party</Btn>}
            {inParty && (playable || it.Type === 'Series') && (
              <Btn
                onClick={run(async () => {
                  const id = playable ? it.Id : (await api.startEpisode(it.Id))?.Id;
                  if (!id) throw new Error('empty');
                  addToQueue([id]);
                }, 'Added to Up next in your party')}
              >
                Add to your watch party
              </Btn>
            )}
            {(resume || !!u.PlaybackPositionTicks) && <Btn onClick={run(() => api.hideFromResume(it.Id), 'Removed from Continue Watching')}>Remove from Continue Watching</Btn>}
            <div className="im__sep" />
            <Btn onClick={run(() => api.setPlayed(it.Id, !u.Played), u.Played ? 'Marked unwatched' : 'Marked watched')}>{u.Played ? 'Mark unwatched' : 'Mark watched'}</Btn>
            <Btn onClick={run(() => api.setFavorite(it.Id, !u.IsFavorite), u.IsFavorite ? 'Removed from favorites' : 'Added to favorites')}>
              {u.IsFavorite ? 'Remove from favorites' : 'Add to favorites'}
            </Btn>
            <Btn onClick={run(() => api.setLiked(it.Id, !u.Likes), u.Likes ? 'Removed from watchlist' : 'Added to watchlist')}>{u.Likes ? 'Remove from watchlist' : 'Add to watchlist'}</Btn>
            <Btn onClick={() => setView('collection')}>Add to collection</Btn>
            <Btn onClick={() => setView('playlist')}>Add to playlist</Btn>
            <div className="im__sep" />
            {playable && <Btn onClick={download}>Download</Btn>}
            {playable && <Btn onClick={copyUrl}>Copy stream URL</Btn>}
            {playable && <Btn onClick={() => setView('info')}>Media info</Btn>}
            {isAdmin && (
              <>
                <div className="im__sep" />
                <Btn onClick={run(() => api.refresh(it.Id, false), 'Refreshing metadata')}>Refresh metadata</Btn>
                <Btn onClick={run(() => api.refresh(it.Id, true), 'Refreshing, replacing images')}>Refresh and replace images</Btn>
                <Btn
                  onClick={() => {
                    closeItemMenu();
                    window.open(classicUrl(`/details?id=${it.Id}`), '_blank', 'noopener');
                  }}
                >
                  Edit metadata, images or identify (Jellyfin)
                </Btn>
              </>
            )}
            {canDelete && (
              <Btn danger onClick={() => setView('delete')}>
                Delete media
              </Btn>
            )}
          </>
        ) : view === 'collection' || view === 'playlist' ? (
          <>
            <button className="im__back" onClick={() => setView('main')}>
              <IChevL /> {view === 'collection' ? 'Add to collection' : 'Add to playlist'}
            </button>
            <form
              className="im__new"
              onSubmit={(e) => {
                e.preventDefault();
                if (!newName.trim()) return;
                const fn = view === 'collection' ? () => api.createCollection(newName.trim(), it.Id) : () => api.createPlaylist(newName.trim(), it.Id);
                run(fn, `Added to ${newName.trim()}`)();
              }}
            >
              <input placeholder={`New ${view} name`} value={newName} onChange={(e) => setNewName(e.target.value)} autoFocus />
              <button className="btn btn--grad">Add</button>
            </form>
            <div className="im__list">
              {(view === 'collection' ? collections : playlists).isLoading && <div className="im__toast">Loading...</div>}
              {(view === 'collection' ? collections.data : playlists.data)?.Items.map((c) => (
                <Btn
                  key={c.Id}
                  onClick={run(() => (view === 'collection' ? api.addToCollection(c.Id, it.Id) : api.addToPlaylist(c.Id, it.Id)), `Added to ${c.Name}`)}
                >
                  {c.Name}
                </Btn>
              ))}
            </div>
          </>
        ) : view === 'info' ? (
          <>
            <button className="im__back" onClick={() => setView('main')}>
              <IChevL /> Media info
            </button>
            <div className="im__info">
              {src ? (
                <>
                  <div><span>Container</span><b>{src.Container}</b></div>
                  {src.Size ? <div><span>Size</span><b>{(src.Size / 1024 ** 3).toFixed(2)} GB</b></div> : null}
                  {src.Bitrate ? <div><span>Bitrate</span><b>{(src.Bitrate / 1e6).toFixed(1)} Mbps</b></div> : null}
                  {src.MediaStreams?.map((s) => (
                    <div key={s.Index}>
                      <span>{s.Type}</span>
                      <b>{s.DisplayTitle}</b>
                    </div>
                  ))}
                </>
              ) : (
                <div>Loading...</div>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="im__confirm">
              Delete <b>{it.Name}</b> from the server? This deletes the file from disk and cannot be undone.
            </div>
            <div className="im__row">
              <button className="btn" onClick={() => setView('main')}>
                Cancel
              </button>
              <button className="btn btn--danger" onClick={run(async () => {
                await api.deleteItem(it.Id);
                if (location.pathname === `/item/${it.Id}`) leave(); // its own page is gone too
              }, 'Deleted')}>
                Delete
              </button>
            </div>
          </>
        )}
      </div>
    </>
  );
}
