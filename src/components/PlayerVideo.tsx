import { useLayoutEffect, useRef, type RefObject } from 'react';
import { hasAirPlay, isStill, newVideo, takeAirVideo, type AirVideo } from '../lib/airplay';

type VideoEvents = Pick<
  HTMLElementEventMap,
  | 'pointerup' | 'touchend' | 'click' | 'dblclick' | 'play' | 'pause' | 'loadeddata' | 'seeking' | 'waiting' | 'playing' | 'timeupdate' | 'durationchange' | 'ended' | 'error'
>;
export type VideoHandlers = { [K in keyof VideoEvents]: (e: VideoEvents[K], v: AirVideo) => void };

/**
 * The player's <video>. Not made by React, because over AirPlay it has to be the element that the TV was chosen for
 * (see lib/airplay). Every other browser gets a new one each time.
 */
export function PlayerVideo({ video, fit, on }: { video: RefObject<AirVideo | null>; fit: string; on: VideoHandlers }) {
  const slot = useRef<HTMLDivElement>(null);
  const latest = useRef(on);
  latest.current = on;

  useLayoutEffect(() => {
    const v = hasAirPlay ? takeAirVideo() : newVideo();
    v.className = 'player__video';
    video.current = v;
    slot.current!.append(v);
    const bound = (Object.keys(latest.current) as (keyof VideoHandlers)[]).map((name) => {
      const f = (e: Event) => {
        if (!isStill(v)) (latest.current[name] as (e: Event, v: AirVideo) => void)(e, v);
      };
      v.addEventListener(name, f);
      return () => v.removeEventListener(name, f);
    });
    return () => {
      bound.forEach((off) => off());
      video.current = null;
      v.remove();
    };
  }, [video]);
  useLayoutEffect(() => {
    if (video.current) video.current.style.objectFit = fit;
  }, [video, fit]);

  return <div ref={slot} style={{ display: 'contents' }} />;
}
