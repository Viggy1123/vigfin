import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, JF, session, type Item, type TrickplayInfo } from '../api/jellyfin';

export const fmt = (s: number) => {
  s = isFinite(s) ? Math.max(0, Math.floor(s)) : 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};

/** What the player knows about trickplay, shown in Playback Info to make problems obvious. */
export const trickplayStatus = { text: 'Checking…' };

/** Picks the trickplay sheet closest to 320px wide for the playing media source. */
export function useTrickplay(item: Item | undefined, sourceId: string | undefined) {
  const extra = useQuery({
    queryKey: ['trickplay', item?.Id],
    queryFn: () => api.trickplay(item!.Id),
    enabled: !!item && !item.Trickplay,
    staleTime: Infinity,
  });
  const data = item?.Trickplay ?? extra.data ?? undefined;
  const tp = useMemo(() => {
    const all = data;
    // Only ever use the thumbnails of the file that is actually playing. Items with two versions
    // (two files) have separate trickplay per file, and the other file's timing won't match.
    if (!all || !item || !sourceId) return null;
    const bySource = all[sourceId];
    if (!bySource) return null;
    const infos = Object.values(bySource);
    if (!infos.length) return null;
    const info = infos.reduce((a, b) => (Math.abs(b.Width - 320) < Math.abs(a.Width - 320) ? b : a));
    const src = sourceId;
    return { info, url: (n: number) => `${JF}/Videos/${item.Id}/Trickplay/${info.Width}/${n}.jpg?MediaSourceId=${src}&ApiKey=${session().token}` };
  }, [data, item, sourceId]);
  // check the first tile sheet once, so Playback Info can say exactly what's wrong
  useEffect(() => {
    if (!item) return;
    if (!tp) {
      trickplayStatus.text = !sourceId ? 'Waiting for playback…' : item.Trickplay || extra.isFetched ? 'None on the server for the file that is playing' : 'Checking…';
      return;
    }
    const { info } = tp;
    trickplayStatus.text = `${info.Width}px, ${info.ThumbnailCount} thumbs, checking image…`;
    fetch(tp.url(0))
      .then((r) => {
        trickplayStatus.text = r.ok
          ? `OK (${info.Width}px, ${info.ThumbnailCount} thumbs every ${info.Interval / 1000}s)`
          : `Image request failed: HTTP ${r.status}`;
      })
      .catch((e) => (trickplayStatus.text = `Image request failed: ${e}`));
  }, [tp, item, extra.isFetched, sourceId]);
  return tp;
}

export function Thumb({ info, url, t, w = 240 }: { info: TrickplayInfo; url: (n: number) => string; t: number; w?: number }) {
  const per = info.TileWidth * info.TileHeight;
  const n = Math.min(info.ThumbnailCount - 1, Math.max(0, Math.floor((t * 1000) / info.Interval)));
  const sheet = Math.floor(n / per);
  const i = n % per;
  const x = (i % info.TileWidth) * info.Width;
  const y = Math.floor(i / info.TileWidth) * info.Height;
  const k = w / info.Width;
  return (
    <div className="seekprev__img" style={{ width: w, height: info.Height * k }}>
      <img
        src={url(sheet)}
        alt=""
        draggable={false}
        onError={(e) => (e.currentTarget.parentElement!.style.display = 'none')}
        style={{ width: 'auto', height: 'auto', transformOrigin: '0 0', transform: `scale(${k}) translate(${-x}px, ${-y}px)` }}
      />
    </div>
  );
}

/**
 * Seek bar with pointer scrubbing: the knob follows the mouse/finger immediately (no waiting on the
 * video element), the seek is committed on release, and hovering shows a trickplay thumbnail.
 */
export function SeekBar({
  time,
  total,
  buffered,
  chapters,
  item,
  sourceId,
  onSeek,
  onActivity,
}: {
  time: number;
  total: number;
  buffered: number;
  chapters: number[];
  item?: Item;
  sourceId?: string;
  onSeek: (t: number) => void;
  onActivity: () => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const [scrub, setScrub] = useState<number | null>(null); // dragging position (seconds)
  const [pending, setPending] = useState<{ t: number; at: number } | null>(null); // committed, waiting for video
  const [hover, setHover] = useState<number | null>(null); // x fraction under the mouse
  const tp = useTrickplay(item, sourceId);

  const frac = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - r.left) / r.width));
  };
  // Hold the committed spot until the video reports a time near it (or 4s pass), so the knob never jumps back.
  const pendingLive = pending && Math.abs(time - pending.t) > 1.5 && performance.now() - pending.at < 4000;
  const shown = scrub ?? (pendingLive ? pending!.t : time);
  const pct = total ? (shown / total) * 100 : 0;
  const previewT = scrub ?? (hover !== null ? hover * total : null);

  return (
    <div className="seek">
      <span className="seek__cur">{fmt(shown)}</span>
      <div
        ref={bar}
        className={`seek__bar ${scrub !== null ? 'seek__bar--drag' : ''}`}
        role="slider"
        tabIndex={0}
        aria-label="Seek"
        aria-valuemin={0}
        aria-valuemax={Math.round(total)}
        aria-valuenow={Math.round(shown)}
        aria-valuetext={fmt(shown)}
        onPointerDown={(e) => {
          if (!total || e.button > 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          setScrub(frac(e.clientX) * total);
          onActivity();
        }}
        onPointerMove={(e) => {
          if (!total) return;
          const f = frac(e.clientX);
          if (e.pointerType === 'mouse') setHover(f);
          if (scrub !== null) {
            setScrub(f * total);
            onActivity();
          }
        }}
        onPointerUp={(e) => {
          if (scrub === null) return;
          const t = frac(e.clientX) * total;
          setScrub(null);
          setPending({ t, at: performance.now() });
          onSeek(t);
        }}
        onPointerCancel={() => setScrub(null)}
        onPointerLeave={() => setHover(null)}
        onKeyDown={(e) => {
          const d = e.key === 'ArrowRight' ? 10 : e.key === 'ArrowLeft' ? -10 : 0;
          if (!d) return;
          e.preventDefault();
          e.stopPropagation();
          onSeek(time + d);
        }}
      >
        <div className="seek__track">
          <div className="seek__buf" style={{ transform: `scaleX(${total ? Math.min(1, buffered / total) : 0})` }} />
          <div className="seek__fill" style={{ transform: `scaleX(${pct / 100})` }} />
        </div>
        {total > 0 && chapters.map((c) => <span key={c} className="seek__chapter" style={{ left: `${(c / total) * 100}%` }} />)}
        <span className="seek__thumb" style={{ left: `${pct}%` }} />
        {previewT !== null && total > 0 && (
          <div className="seekprev" style={{ left: `clamp(${tp ? 120 : 30}px, ${(previewT / total) * 100}%, calc(100% - ${tp ? 120 : 30}px))` }}>
            {tp && <Thumb info={tp.info} url={tp.url} t={previewT} />}
            <span className="seekprev__time">{fmt(previewT)}</span>
          </div>
        )}
      </div>
      <span className="seek__tot">{fmt(total)}</span>
      <span className="seek__rem">-{fmt(total - shown)}</span>
    </div>
  );
}
