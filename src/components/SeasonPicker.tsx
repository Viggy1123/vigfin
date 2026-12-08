import { useEffect, useMemo, useState } from 'react';
import { MediaStatus, RequestStatus, type SeerrDetails } from '../api/seerr';

/** Per-season state for a show: what is already on the server or already requested. */
export function seasonStates(d: SeerrDetails) {
  const map = new Map<number, 'available' | 'partial' | 'requested'>();
  for (const s of d.mediaInfo?.seasons ?? []) {
    if (s.status === MediaStatus.AVAILABLE) map.set(s.seasonNumber, 'available');
    else if (s.status === MediaStatus.PARTIALLY_AVAILABLE) map.set(s.seasonNumber, 'partial');
    else if (s.status === MediaStatus.PENDING || s.status === MediaStatus.PROCESSING) map.set(s.seasonNumber, 'requested');
  }
  for (const r of d.mediaInfo?.requests ?? []) {
    if (r.status === RequestStatus.DECLINED || r.status === RequestStatus.FAILED) continue;
    for (const s of r.seasons ?? []) if (!map.has(s.seasonNumber)) map.set(s.seasonNumber, 'requested');
  }
  return map;
}
const LABEL = { available: 'Available', partial: 'Partially available', requested: 'Requested' } as const;

/** Seerr-style season chooser: one row per season with its episode count and status. */
export function SeasonPicker({ details, busy, onClose, onSubmit }: { details: SeerrDetails; busy: boolean; onClose: () => void; onSubmit: (seasons: number[]) => void }) {
  const states = useMemo(() => seasonStates(details), [details]);
  // regular seasons first, specials (season 0) last
  const seasons = useMemo(
    () => [...(details.seasons ?? [])].sort((a, b) => (a.seasonNumber === 0 ? 1 : b.seasonNumber === 0 ? -1 : a.seasonNumber - b.seasonNumber)),
    [details.seasons],
  );
  const open = seasons.filter((s) => !states.has(s.seasonNumber));
  const regular = open.filter((s) => s.seasonNumber > 0);
  const [picked, setPicked] = useState<Set<number>>(() => new Set(regular.map((s) => s.seasonNumber)));
  const allOn = regular.length > 0 && regular.every((s) => picked.has(s.seasonNumber));
  const eps = seasons.filter((s) => picked.has(s.seasonNumber)).reduce((n, s) => n + (s.episodeCount ?? 0), 0);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);

  const toggle = (n: number) =>
    setPicked((p) => {
      const x = new Set(p);
      if (x.has(n)) x.delete(n);
      else x.add(n);
      return x;
    });

  return (
    <div className="sp__scrim" onClick={onClose}>
      <div className="sp" role="dialog" aria-modal aria-label="Choose seasons" onClick={(e) => e.stopPropagation()}>
        <h2>Request {details.name ?? details.title}</h2>
        <p className="sp__sub">Pick the seasons you want.</p>
        <div className="sp__head">
          <label className="sp__check">
            <input
              type="checkbox"
              checked={allOn}
              disabled={!regular.length}
              onChange={() => setPicked(allOn ? new Set() : new Set(regular.map((s) => s.seasonNumber)))}
            />
            <span>Season</span>
          </label>
          <span>Episodes</span>
          <span>Status</span>
        </div>
        <div className="sp__list">
          {seasons.map((s) => {
            const st = states.get(s.seasonNumber);
            return (
              <label key={s.seasonNumber} className={`sp__row ${st ? 'sp__row--off' : ''}`}>
                <span className="sp__check">
                  <input type="checkbox" checked={!!st || picked.has(s.seasonNumber)} disabled={!!st} onChange={() => toggle(s.seasonNumber)} />
                  <span>
                    {s.seasonNumber === 0 ? 'Specials' : `Season ${s.seasonNumber}`}
                    {s.airDate && <small>{s.airDate.slice(0, 4)}</small>}
                  </span>
                </span>
                <span className="sp__eps">{s.episodeCount}</span>
                <span className={`sp__st ${st ? `sp__st--${st}` : ''}`}>{st ? LABEL[st] : 'Not requested'}</span>
              </label>
            );
          })}
        </div>
        <div className="sp__foot">
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn--grad" disabled={!picked.size || busy} onClick={() => onSubmit([...picked].sort((a, b) => a - b))}>
            {busy ? 'Requesting...' : picked.size ? `Request ${picked.size} season${picked.size > 1 ? 's' : ''} (${eps} episodes)` : 'Pick a season'}
          </button>
        </div>
      </div>
    </div>
  );
}
