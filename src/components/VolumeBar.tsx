import { useRef, useState } from 'react';

/**
 * Volume slider driven by pointer position, so the knob's center sits exactly under the finger or
 * mouse (a native range input offsets its thumb near the ends). Shows the level above the knob
 * while hovering or dragging. Works when the bar is rotated to stand upright (Netflix style).
 */
export function VolumeBar({ level, onChange }: { level: number; onChange: (v: number) => void }) {
  const bar = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState(false);
  const [hover, setHover] = useState(false);
  const at = (e: React.PointerEvent) => {
    const r = bar.current!.getBoundingClientRect();
    const upright = r.height > r.width; // rotated -90deg: bottom is 0, top is 100
    const f = upright ? (r.bottom - e.clientY) / r.height : (e.clientX - r.left) / r.width;
    return Math.round(Math.min(1, Math.max(0, f)) * 100) / 100;
  };
  const pct = Math.round(level * 100);
  return (
    <div
      ref={bar}
      className={`volume__bar ${drag ? 'volume__bar--drag' : ''}`}
      role="slider"
      tabIndex={0}
      aria-label="Volume"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      onPointerDown={(e) => {
        if (e.button > 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag(true);
        onChange(at(e));
      }}
      onPointerMove={(e) => drag && onChange(at(e))}
      onPointerUp={() => setDrag(false)}
      onPointerCancel={() => setDrag(false)}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      onKeyDown={(e) => {
        const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 0.05 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -0.05 : 0;
        if (!d) return;
        e.preventDefault();
        e.stopPropagation();
        onChange(Math.min(1, Math.max(0, Math.round((level + d) * 100) / 100)));
      }}
    >
      <div className="volume__fill" style={{ transform: `scaleX(${level})` }} />
      <span className="volume__thumb" style={{ left: `${level * 100}%` }}>
        {(drag || hover) && <span className="volume__num">{pct}</span>}
      </span>
    </div>
  );
}
