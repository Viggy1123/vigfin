import { useEffect, useRef, useState } from 'react';
import { useParty, type Member } from '../lib/party';
import { canPopOut, popIn, popOut, usePopped } from '../lib/popOut';
import { useVoice } from '../lib/voice';
import { Avatar } from './PartyPerson';
import { IClose, IMic, IPin, IPopOut } from './Icons';

// ---------- who floats over the movie ----------

/** By user, so that it stays when someone reconnects. Kept outside React: the next episode opens a new player. */
const floating = new Set<string>();
const hidden = new Set<string>();
let version = 0;
const again = new Set<(n: number) => void>();
const redraw = () => {
  version++;
  again.forEach((f) => f(version));
};
function useFloating() {
  const [, set] = useState(0);
  useEffect(() => {
    again.add(set);
    return () => void again.delete(set);
  }, []);
}

/** Everyone in the voice chat whose camera is on. */
function useCams() {
  const party = useParty();
  const v = useVoice();
  return v.status === 'on' ? party.members.filter((m) => m.voice && (m.id === party.me ? v.cam === 'on' : m.voice.cam)) : [];
}

function Picture({ m, children, over }: { m: Member; children?: (video: () => HTMLVideoElement | null) => React.ReactNode; over?: boolean }) {
  const v = useVoice();
  const party = useParty();
  const ref = useRef<HTMLVideoElement>(null);
  const stream = v.pictures[m.id];
  const [late, setLate] = useState(false);
  const [on, setOn] = useState(false);
  const had = useRef(false);
  useEffect(() => {
    if (stream) had.current = true;
    setOn(false);
    if (ref.current) ref.current.srcObject = stream ?? null;
    if (stream) return setLate(false);
    const t = window.setTimeout(() => setLate(true), 15_000);
    return () => window.clearTimeout(t);
  }, [stream]);
  return (
    <>
      <span className="pcam__wait">
        <Avatar user={m.user} name={m.name} />
        {!on && !over && <small>{had.current ? (late ? 'The connection is too weak for a picture' : 'Reconnecting') : late ? 'Only sound gets through between your networks' : 'Connecting'}</small>}
      </span>
      <video ref={ref} autoPlay muted playsInline disablePictureInPicture={false} onPlaying={() => setOn(true)} style={{ opacity: on ? 1 : 0 }} className={m.id === party.me ? 'pcam__me' : ''} aria-label={`Camera of ${m.name}`} />
      <span className="pcam__name">
        {m.voice!.muted && <IMic off />}
        {m.id === party.me ? 'You' : m.name}
      </span>
      {children?.(() => ref.current)}
    </>
  );
}

function PopOut({ m, video }: { m: Member; video: () => HTMLVideoElement | null }) {
  const [no, setNo] = useState(false);
  if (!canPopOut()) return null;
  return (
    <button onClick={() => void popOut(m.id, m.name, video()).then((ok) => setNo(!ok))} aria-label={`Open ${m.name} in a window`} title={no ? 'The browser blocked the window. Allow pop-ups for Vigfin' : 'Own window'}>
      <IPopOut />
    </button>
  );
}

/** In the panel. `player`: there is a movie for them to float over. */
export function CamGrid({ player }: { player: boolean }) {
  const cams = useCams();
  const { talking } = useVoice();
  const popped = usePopped();
  useFloating();
  if (!cams.length) return null;
  return (
    <div className={`pcams ${cams.length === 1 ? 'pcams--one' : ''}`}>
      {cams.map((m) => {
        const away = popped.includes(m.id) ? 'In its own window' : player && floating.has(m.user) ? 'Over the movie' : '';
        return (
          <div key={m.id} className={`pcam ${talking.includes(m.user) ? 'pcam--talk' : ''}`}>
            {away ? (
              <span className="pcam__away">
                {m.name}
                <small>{away}</small>
                <button
                  className="pm__link"
                  onClick={() => {
                    floating.delete(m.user);
                    if (popped.includes(m.id)) popIn(m.id);
                    redraw();
                  }}
                >
                  Bring back
                </button>
              </span>
            ) : (
              <Picture m={m}>
                {(video) => (
                  <span className="pcam__btns">
                    {player && (
                      <button
                        onClick={() => {
                          floating.add(m.user);
                          hidden.delete(m.user);
                          redraw();
                        }}
                        aria-label={`Put ${m.name} over the movie`}
                        title="Over the movie"
                      >
                        <IPin />
                      </button>
                    )}
                    <PopOut m={m} video={video} />
                  </span>
                )}
              </Picture>
            )}
          </div>
        );
      })}
    </div>
  );
}

interface Spot {
  /** Middle of the picture, as a part of the player. */
  x: number;
  y: number;
  /** Width in pixels. */
  w: number;
}
const spots = new Map<string, Spot>();
const RATIO = 16 / 10;

/** Drag it anywhere, and make it bigger at the corner. */
function Float({ m, i }: { m: Member; i: number }) {
  const { talking } = useVoice();
  const box = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<Spot>(() => spots.get(m.user) ?? { x: 0.88, y: Math.min(0.85, 0.24 + i * 0.22), w: 190 });
  useEffect(() => void spots.set(m.user, spot), [m.user, spot]);
  const drag = (size: boolean) => (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button') || e.button) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    const r = box.current!.parentElement!.getBoundingClientRect();
    const [x0, y0, s0] = [e.clientX, e.clientY, spot];
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const [dx, dy] = [ev.clientX - x0, ev.clientY - y0];
      if (size) {
        const w = Math.max(110, Math.min(r.width * 0.6, s0.w + Math.max(dx, dy * RATIO)));
        // the top left corner stays where it is
        setSpot({ w, x: s0.x + (w - s0.w) / 2 / r.width, y: s0.y + (w - s0.w) / 2 / RATIO / r.height });
      } else setSpot({ ...s0, x: Math.max(0, Math.min(1, s0.x + dx / r.width)), y: Math.max(0, Math.min(1, s0.y + dy / r.height)) });
    };
    const end = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  };
  const [half, tall] = [spot.w / 2, spot.w / RATIO / 2];
  return (
    <div
      ref={box}
      className={`pcam pcam--float ${talking.includes(m.user) ? 'pcam--talk' : ''}`}
      // never past the edge, also after the window got smaller
      style={{ width: spot.w, left: `clamp(8px, calc(${spot.x * 100}% - ${half}px), calc(100% - ${spot.w + 8}px))`, top: `clamp(8px, calc(${spot.y * 100}% - ${tall}px), calc(100% - ${tall * 2 + 8}px))` }}
      onPointerDown={drag(false)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <Picture m={m} over>
        {(video) => (
          <span className="pcam__btns">
            <PopOut m={m} video={video} />
            <button
              onClick={() => {
                floating.delete(m.user);
                hidden.add(m.user);
                redraw();
              }}
              aria-label={`Take ${m.name} off the movie`}
              title="Take off the movie"
            >
              <IClose />
            </button>
          </span>
        )}
      </Picture>
      <i className="pcam__size" onPointerDown={drag(true)} aria-hidden />
    </div>
  );
}

/** Over the movie: whoever was put there, and with the panel closed the others too. */
export function CamFloats({ panel }: { panel: boolean }) {
  const party = useParty();
  const cams = useCams();
  const popped = usePopped();
  useFloating();
  const show = cams.filter((m) => !popped.includes(m.id) && (floating.has(m.user) || (!panel && m.id !== party.me && !hidden.has(m.user))));
  return (
    <div className="pcamlayer">
      {show.map((m, i) => (
        <Float key={m.user} m={m} i={i} />
      ))}
    </div>
  );
}
