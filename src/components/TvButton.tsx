import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { castTargets } from '../api/playback';
import { hasAirPlay, pickAirPlay, prepareAirPlay, useOnTv } from '../lib/airplay';
import { setTvTarget, useTvTarget, type TvTarget } from '../lib/tvTarget';
import { IAirPlay } from './Icons';
import { isMac } from './TvPicker';

/** In the menu bar: choose the TV first, then everything you play goes there. */
export const TvButton = () => (hasAirPlay ? <AirPlayButton /> : <TvMenu />);

function AirPlayButton() {
  const on = useOnTv();
  useEffect(() => void prepareAirPlay(), []);
  return (
    <button className={`iconbtn nav__tv ${on ? 'on' : ''}`} onClick={pickAirPlay} aria-label="AirPlay" aria-pressed={on} title={on ? 'Movies play on the TV' : 'AirPlay to a TV'}>
      <IAirPlay />
    </button>
  );
}

function TvMenu() {
  const target = useTvTarget();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  const pick = (t: TvTarget | null) => {
    setTvTarget(t);
    setOpen(false);
  };
  return (
    <div className="nav__tvwrap" ref={ref}>
      <button className={`iconbtn nav__tv ${target ? 'on' : ''}`} onClick={() => setOpen((o) => !o)} aria-label="Play on a TV" aria-expanded={open} title={target ? `Movies play on ${target.name}` : 'Play on a TV'}>
        <IAirPlay />
      </button>
      {open && <TvList target={target} pick={pick} />}
    </div>
  );
}

function TvList({ target, pick }: { target: TvTarget | null; pick: (t: TvTarget | null) => void }) {
  const found = useQuery({ queryKey: ['cast-targets'], queryFn: castTargets, refetchInterval: 4000, staleTime: 0, gcTime: 0 });
  // the same device can have an old session next to its current one
  const tvs = (found.data ?? []).filter((t, i, all) => all.findIndex((x) => x.DeviceId === t.DeviceId) === i);
  const gone = target && found.data && !tvs.some((t) => t.DeviceId === target.id);
  return (
    <div className="menu nav__tvmenu">
      <h3>Play movies on</h3>
      <button className={`pm__opt ${target ? '' : 'on'}`} onClick={() => pick(null)}>
        This device
      </button>
      {tvs.map((t) => (
        <button key={t.DeviceId} className={`pm__opt ${target?.id === t.DeviceId ? 'on' : ''}`} onClick={() => pick({ id: t.DeviceId, name: t.DeviceName })}>
          {t.DeviceName}
        </button>
      ))}
      {gone && (
        <button className="pm__opt on" onClick={() => pick(target)}>
          {target.name}
          <span className="pm__val">Not open</span>
        </button>
      )}
      {found.isPending && <p className="pm__none">Looking for TVs…</p>}
      {found.isError && <p className="pm__none">The server couldn't list your TVs.</p>}
      {found.data && (!tvs.length || gone) && <p className="pm__none">Open Vigfin on the TV, signed in as you, and it shows up here.</p>}
      {isMac && <p className="pm__none">For AirPlay, open Vigfin in Safari. Apple doesn't allow it in other browsers.</p>}
    </div>
  );
}
