import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Item } from '../api/jellyfin';
import { trailersOf } from '../lib/trailers';
import './trailer.css';

const YT = 'https://www.youtube-nocookie.com';
/** the mouse going on and off the sound button, for a parent that React doesn't see around it */
type Over = { onMouseEnter: () => void; onMouseLeave: () => void };
let sound = false; // stays on for the next trailer, until the page is reloaded

/**
 * An item's trailer, filling its (positioned) parent. Nothing shows until the video really runs, so a trailer that is
 * missing, blocked or slow leaves the picture underneath as it was. YouTube's player is driven with the messages its
 * own script uses, which saves loading that script.
 */
export default function Trailer({ item, bare, over }: { item: Item; bare?: boolean; over?: Over }) {
  const id = item.SeriesId && item.Type === 'Episode' ? item.SeriesId : item.Id;
  const q = useQuery({ queryKey: ['trailer', id], queryFn: () => trailersOf(item), staleTime: 60 * 60_000, retry: false });
  const [at, setAt] = useState(0);
  const key = q.data?.[at];
  return key ? <Video key={key} id={key} bare={bare} over={over} failed={() => setAt((n) => n + 1)} /> : null;
}

/**
 * One YouTube video. `full` is the TV app's trailer page: with sound from the start, and the whole picture instead of
 * the cropped one.
 */
export function Video({ id, failed, ended, full, bare, over }: { id: string; failed: () => void; ended?: () => void; full?: boolean; /** no sound button */ bare?: boolean; over?: Over }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [playing, setPlaying] = useState(false);
  const [loud, setLoud] = useState(full || sound);
  const send = (m: object) => frame.current?.contentWindow?.postMessage(JSON.stringify({ id, channel: 'widget', ...m }), YT);
  const command = (func: string, args: unknown[] = []) => send({ event: 'command', func, args });

  const onFail = useRef(failed);
  onFail.current = failed;
  const onEnd = useRef(ended);
  onEnd.current = ended;
  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.origin !== YT || typeof e.data !== 'string') return;
      let m: { event?: string; info?: unknown };
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      if (m.event === 'onError') return onFail.current(); // removed, private, or not allowed outside YouTube: try the next one
      const state = m.event === 'onStateChange' ? m.info : (m.info as { playerState?: number } | null)?.playerState;
      if (state === 1) setPlaying(true);
      else if (state === 0) {
        setPlaying(false); // the end: back to the picture
        onEnd.current?.();
      }
    };
    addEventListener('message', hear);
    return () => removeEventListener('message', hear);
  }, []);

  // browsers only start videos by themselves without sound, so it comes on after the start
  useEffect(() => {
    if (!playing) return;
    command(loud ? 'unMute' : 'mute');
    if (loud) command('setVolume', [full ? 100 : 60]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, loud]);

  return (
    <div className={`trailer ${playing ? 'trailer--on' : ''} ${full ? 'trailer--full' : ''}`}>
      <iframe
        ref={frame}
        title="Trailer"
        tabIndex={-1}
        allow="autoplay; encrypted-media"
        // YouTube refuses to play for pages that don't say where they are
        referrerPolicy="strict-origin-when-cross-origin"
        src={`${YT}/embed/${id}?autoplay=1&mute=1&controls=0&disablekb=1&fs=0&playsinline=1&rel=0&iv_load_policy=3&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`}
        onLoad={() => {
          send({ event: 'listening' });
          command('addEventListener', ['onStateChange']);
          command('addEventListener', ['onError']);
        }}
      />
      {playing && !full && !bare && (
        <button
          type="button"
          className="trailer__sound"
          {...over}
          tabIndex={-1}
          aria-label={loud ? 'Mute trailer' : 'Trailer sound on'}
          title={loud ? 'Mute' : 'Sound on'}
          onClick={(e) => {
            // the card around it is a link
            e.preventDefault();
            e.stopPropagation();
            setLoud((sound = !loud));
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M11 5 6 9H3v6h3l5 4V5Z" fill="currentColor" />
            {loud ? <path d="M15.5 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" /> : <path d="m16 9.5 5 5m0-5-5 5" />}
          </svg>
        </button>
      )}
    </div>
  );
}
