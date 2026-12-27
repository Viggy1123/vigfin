import { useDeferredValue, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, posterImage, yearRange, type Item } from '../api/jellyfin';
import { addToQueue, control, isHost, mayControl, send, type Party, type QueueEntry } from '../lib/party';
import { titleOf, useItem } from '../lib/partyPlan';
import { closeMatches } from '../lib/search';
import { showMessage } from '../lib/remote';
import { QUEUE_MAX } from '../../party/protocol';
import { IChevDown, IChevUp, IClose, IPlay, IPlus } from './Icons';
import { Img } from './Img';

/** What the party watches next: everyone can add to it, without leaving the video. */
export function PartyQueue({ party, me }: { party: Party; me?: string }) {
  const [text, setText] = useState('');
  const q = useDeferredValue(text.trim());
  const found = useQuery({
    queryKey: ['party', 'find', q],
    queryFn: ({ signal }) => api.items({ searchTerm: q, includeItemTypes: 'Movie,Series', recursive: true, limit: 30 }, signal),
    enabled: q.length > 1,
    staleTime: 60_000,
  });
  const on = party.status === 'on';
  const free = mayControl(party);
  const add = async (it: Item) => {
    setText('');
    try {
      // a show means the episode this person would watch next
      const id = it.Type === 'Series' ? (await api.startEpisode(it.Id))?.Id : it.Id;
      if (id) addToQueue([id]);
    } catch {
      showMessage(undefined, "That couldn't be added. Try again in a moment.", 4000);
    }
  };
  const results = closeMatches(found.data?.Items, q).slice(0, 12);
  return (
    <div className="pq">
      <input
        className="pq__find"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.nativeEvent.stopPropagation();
          if (e.key === 'Escape') setText('');
          if (e.key === 'Enter' && results[0]) void add(results[0]);
        }}
        placeholder="Find something to add"
        aria-label="Find something to add"
        autoComplete="off"
        disabled={!on || party.queue.length >= QUEUE_MAX}
      />
      {q.length > 1 ? (
        <div className="pq__list">
          {results.map((it) => (
            <button key={it.Id} className="pq__row pq__row--add" onClick={() => void add(it)}>
              <span className="pq__pic"><Img src={posterImage(it, 80)} /></span>
              <span className="pq__name">
                <b>{it.Name}</b>
                <small>{it.Type === 'Series' ? 'Show, next episode' : yearRange(it)}</small>
              </span>
              <IPlus />
            </button>
          ))}
          {!results.length && <p className="pp__ev">{found.isFetching ? 'Searching' : found.isError ? "The search didn't work. Try again in a moment." : 'Nothing found'}</p>}
        </div>
      ) : (
        <div className="pq__list">
          {party.queue.map((e, i) => (
            <Entry key={e.id} e={e} i={i} last={i === party.queue.length - 1} free={on && free} mine={on && (free || e.user === me)} />
          ))}
          {!party.queue.length && <p className="pp__ev">{party.state.item ? 'Nothing yet. What you add here plays by itself after this one.' : 'No ideas yet. Find something above, then press play next to it.'}</p>}
          {!!party.queue.length && !isHost(party) && !free && <p className="pp__ev">The host decides the order.</p>}
        </div>
      )}
    </div>
  );
}

function Entry({ e, i, last, free, mine }: { e: QueueEntry; i: number; last: boolean; free: boolean; mine: boolean }) {
  const it = useItem(e.item);
  const name = it.isError ? 'Not in your library' : titleOf(it.data) || ' ';
  return (
    <div className="pq__row">
      <span className="pq__pic"><Img src={it.data && posterImage(it.data, 80)} /></span>
      <span className="pq__name">
        <b>{name}</b>
        <small>Added by {e.name}</small>
      </span>
      {free && i > 0 && (
        <button className="pq__btn" onClick={() => send({ t: 'queue-move', id: e.id, to: i - 1 })} aria-label={`Move ${name} up`} title="Move up">
          <IChevUp />
        </button>
      )}
      {free && !last && (
        <button className="pq__btn" onClick={() => send({ t: 'queue-move', id: e.id, to: i + 1 })} aria-label={`Move ${name} down`} title="Move down">
          <IChevDown />
        </button>
      )}
      {free && (
        <button className="pq__btn" onClick={() => control({ t: 'next', id: e.id })} aria-label={`Play ${name} now`} title="Play now">
          <IPlay />
        </button>
      )}
      {mine && (
        <button className="pq__btn" onClick={() => send({ t: 'queue-remove', id: e.id })} aria-label={`Remove ${name}`} title="Remove">
          <IClose />
        </button>
      )}
    </div>
  );
}
