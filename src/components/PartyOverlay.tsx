import { useEffect, useRef, useState } from 'react';
import { clock, eventText, names, onPartyEvent, type Party } from '../lib/party';
import { timeLeft, useSeconds } from '../lib/partyPlan';
import type { PartyPlayer } from '../lib/usePartyPlayer';
import { personColor } from './PartyPerson';
import './party-overlay.css';

interface Bubble {
  key: number;
  user?: string;
  name?: string;
  text: string;
}
interface Float {
  key: number;
  e: string;
  name: string;
  x: number;
}
let keys = 0;

/** What the group is waiting for, if anything. */
function banner(p: Party, blocked: boolean, away: boolean) {
  if (away) return 'Reconnecting to the party';
  if (blocked) return '';
  const s = p.state;
  const slow = [...new Set(p.members.filter((m) => s.waitingFor.includes(m.id) && m.id !== p.me).map((m) => m.name))];
  if (s.phase === 'waiting') return slow.length ? `Waiting for ${names(slow)}` : '';
  if (p.info.startsAt) {
    const left = p.info.startsAt - clock.now();
    const host = p.members.find((m) => m.user === p.info.host && m.online);
    return left > 0 ? `Starts in ${timeLeft(left)}` : host ? 'Starting' : "It's time. Waiting for the host";
  }
  if (s.phase === 'paused' && !s.started) return slow.length ? `${names(slow)} still loading` : p.members.filter((m) => m.online).length > 1 ? 'Everyone is ready. Press play to start' : '';
  return '';
}

/** Shown over the video: chat messages and events that fade away, floating reactions, and what the party waits for. */
export function PartyOverlay({ player, chat }: { player: PartyPlayer; /** false while the chat itself is on screen */ chat: boolean }) {
  const { party, blocked, notice, active } = player;
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [floats, setFloats] = useState<Float[]>([]);
  const showChat = useRef(chat);
  showChat.current = chat;
  useEffect(() => {
    const timers = new Set<number>();
    const later = (ms: number, f: () => void) => {
      const t = window.setTimeout(() => {
        timers.delete(t);
        f();
      }, ms);
      timers.add(t);
    };
    const off = onPartyEvent((ev) => {
      const key = ++keys;
      if (ev.type === 'react') {
        setFloats((f) => [...f.slice(-24), { key, e: ev.e, name: ev.name, x: Math.random() * 70 }]);
        later(3600, () => setFloats((f) => f.filter((x) => x.key !== key)));
      } else if (ev.type === 'log') {
        const { entry } = ev;
        if (!showChat.current || entry.ev === 'hold') return; // the chat, or the banner, says so already
        setBubbles((b) => [...b.slice(-3), { key, ...(entry.text !== undefined ? { user: entry.user, name: entry.name, text: entry.text } : { text: eventText(entry) }) }]);
        later(entry.text !== undefined ? 7000 : 3500, () => setBubbles((b) => b.filter((x) => x.key !== key)));
      }
    });
    return () => {
      off();
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, []);
  useSeconds(active && !!party.info.startsAt);
  // most breaks are over before anyone would notice
  const [away, setAway] = useState(false);
  useEffect(() => {
    setAway(false);
    if (party.status !== 'lost') return;
    const t = window.setTimeout(() => setAway(true), 2500);
    return () => window.clearTimeout(t);
  }, [party.status]);
  const say = active ? notice || banner(party, blocked, away) : '';
  return (
    <div className="pov">
      {say && (
        <div className="pov__banner" role="status">
          {party.state.phase === 'waiting' || away ? <i className="pov__dot" /> : null}
          {say}
        </div>
      )}
      <div className="pov__bubbles" aria-live="polite">
        {bubbles.map((b) => (
          <div key={b.key} className={`pov__bubble ${b.name ? '' : 'pov__bubble--ev'}`}>
            {b.name && <b style={{ color: personColor(b.user!) }}>{b.name}</b>}
            {b.text}
          </div>
        ))}
      </div>
      <div className="pov__floats" aria-hidden>
        {floats.map((f) => (
          <span key={f.key} style={{ left: `${f.x}%` }}>
            {f.e}
            <small>{f.name}</small>
          </span>
        ))}
      </div>
    </div>
  );
}
