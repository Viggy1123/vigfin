import { useEffect, useState } from 'react';
import { inviteAddress, names, useParty, type Party } from '../lib/party';
import { hold, joinVoice, setDucking, setMuted, setPtt, stopVoice, useMic, useVoice, voicePossible, type Voice } from '../lib/voice';
import { Avatar, personColor } from './PartyPerson';
import { IGear, IHangUp, IMic } from './Icons';

/** Mute, or with push to talk: talk while pressed. */
export function MicButton({ className = 'pv__mic' }: { className?: string }) {
  const v = useVoice();
  const open = v.ptt ? v.held : !v.muted;
  const label = v.ptt ? 'Hold to talk' : v.muted ? 'Unmute microphone' : 'Mute microphone';
  const press = v.ptt
    ? {
        onPointerDown: (e: React.PointerEvent) => {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          hold(true);
        },
        onPointerUp: () => hold(false),
        onPointerCancel: () => hold(false),
        onContextMenu: (e: React.MouseEvent) => e.preventDefault(), // a long press on phones
      }
    : { onClick: () => setMuted(!v.muted) };
  return (
    <button className={`${className} ${open ? '' : 'pv--shut'}`} {...press} aria-label={label} title={`${label} (V)`} aria-pressed={v.ptt ? open : undefined}>
      <IMic off={!open} />
    </button>
  );
}

const inVoice = (p: Party) => [...new Map(p.members.filter((m) => m.voice).map((m) => [m.user, m])).values()];

/** Top of the party panel: join the voice chat, or who is in it and my microphone. */
export function VoiceBar({ party }: { party: Party }) {
  const v = useVoice();
  const [more, setMore] = useState(false);
  const there = inVoice(party);
  if (v.status !== 'on')
    return (
      <div className="pv">
        <button className={`pv__join ${there.length ? 'pv__join--live' : ''}`} disabled={v.status === 'joining' || party.status !== 'on' || !voicePossible()} onClick={() => void joinVoice()}>
          <IMic />
          <span>
            <b>{v.status === 'joining' ? 'Joining' : 'Join voice chat'}</b>
            {there.length > 0 && <small>{names(there.map((m) => m.name))} {there.length === 1 ? 'is' : 'are'} in it</small>}
          </span>
        </button>
        {!voicePossible() && <NoMic code={party.info.code} />}
        {v.error && <p className="pp__warn" role="alert">{v.error}</p>}
      </div>
    );
  return (
    <div className="pv">
      <div className="pv__row">
        <MicButton />
        <span className="pv__faces">
          {there.map((m) => (
            <span key={m.user} className={v.talking.includes(m.user) ? 'pv__face pv__face--talk' : 'pv__face'}>
              <Avatar user={m.user} name={m.name} />
              {m.voice!.muted && <i><IMic off /></i>}
            </span>
          ))}
        </span>
        <button className={`pq__btn ${more ? 'on' : ''}`} onClick={() => setMore((x) => !x)} aria-expanded={more} aria-label="Voice settings" title="Voice settings">
          <IGear />
        </button>
        <button className="pq__btn pv__out" onClick={() => stopVoice()} aria-label="Leave voice chat" title="Leave voice chat">
          <IHangUp />
        </button>
      </div>
      {v.ptt && <p className="pv__hint">Hold V or the microphone button to talk.</p>}
      {more && <Settings v={v} />}
    </div>
  );
}

function Settings({ v }: { v: Voice }) {
  return (
    <div className="pv__more">
      <label className="pp__set">
        <input type="checkbox" checked={v.duck} onChange={(e) => setDucking(e.target.checked)} />
        Turn the movie down while others talk
      </label>
      <label className="pp__set">
        <input type="checkbox" checked={v.ptt} onChange={(e) => setPtt(e.target.checked)} />
        Push to talk
      </label>
      {v.mics.length > 1 && (
        <select value={v.mic} onChange={(e) => void useMic(e.target.value)} aria-label="Microphone">
          {v.mics.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

/** Browsers keep the microphone from pages without HTTPS, which is how Vigfin is opened at home. */
function NoMic({ code }: { code: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => void inviteAddress().then((a) => setUrl(a.startsWith('https:') ? `${a}/party/${code}` : '')), [code]);
  return (
    <p className="pp__warn">
      {window.isSecureContext ? "This browser can't use a microphone here." : 'Browsers only allow the microphone on a secure (https) address.'}{' '}
      {!window.isSecureContext && url && <a href={url}>Open this party there</a>}
    </p>
  );
}

/** Over the video, while the panel is closed: who is talking. */
export function VoiceTalkers() {
  const v = useVoice();
  const party = useParty();
  if (v.status !== 'on' || !v.talking.length) return null;
  const who = inVoice(party).filter((m) => v.talking.includes(m.user));
  return (
    <div className="pvt" aria-hidden>
      {who.map((m) => (
        <span key={m.user}>
          <i style={{ background: personColor(m.user) }} />
          {m.name}
        </span>
      ))}
    </div>
  );
}
