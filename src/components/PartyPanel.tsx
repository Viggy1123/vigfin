import { useEffect, useRef, useState } from 'react';
import { copyText } from '../lib/clipboard';
import { changeSettings, endParty, eventText, inviteLink, isHost, leaveParty, send, type LogEntry, type Member, type Party } from '../lib/party';
import { CHAT_MAX } from '../../party/protocol';
import { setPersonVolume, personVolume, useVoice } from '../lib/voice';
import { PartyReacts } from './PartyReacts';
import { PartyQueue } from './PartyQueue';
import { VoiceBar, type MovieVolume } from './PartyVoice';
import { Avatar } from './PartyPerson';
import { IClose, ICrown, IParty } from './Icons';
import './party.css';

const STATUS: Record<Member['status'], string> = { ready: '', loading: 'Loading', buffering: 'Buffering', away: 'Away', blocked: 'Needs to tap play' };
const DEVICE: Record<Member['device'], string> = { computer: 'Computer', phone: 'Phone', tv: 'TV' };

export function Invite({ code, big }: { code: string; big: boolean }) {
  const [msg, setMsg] = useState('');
  const [homeOnly, setHomeOnly] = useState(false);
  useEffect(() => void inviteLink(code).then((l) => setHomeOnly(l.homeOnly)), [code]);
  const flash = (m: string) => {
    setMsg(m);
    window.setTimeout(() => setMsg(''), 2500);
  };
  const share = async () => {
    const { url } = await inviteLink(code);
    if (matchMedia('(pointer: coarse)').matches && navigator.share) {
      try {
        return void (await navigator.share({ title: 'Watch party', text: `Watch with me. Party code: ${code}`, url }));
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
      }
    }
    flash((await copyText(url)) ? 'Link copied' : `Couldn't copy. The link is ${url}`);
  };
  return (
    <div className={`pp__invite ${big ? 'pp__invite--big' : ''}`}>
      {big && <p>Send friends the link, or tell them the code. On a TV, they choose Watch Party in the menu and type it in.</p>}
      <div className="pp__inviterow">
        <span className="pp__code" title="Party code">
          {code.slice(0, 3)} {code.slice(3)}
        </span>
        <button className="btn btn--grad" onClick={share}>
          {msg || 'Invite'}
        </button>
      </div>
      {big && homeOnly && <p className="pp__warn">This link uses your home address, so it only works at home. For friends elsewhere, open Vigfin at its public address first.</p>}
    </div>
  );
}

function People({ p }: { p: Party }) {
  const host = isHost(p);
  const voice = useVoice();
  const mine = p.members.find((m) => m.id === p.me)?.user;
  const users = [...new Set(p.members.map((m) => m.user))];
  return (
    <div className="pp__people">
      {users.map((u) => {
        const all = p.members.filter((m) => m.user === u);
        const on = all.filter((m) => m.online);
        const m = on[0] ?? all[0];
        const talk = on.find((x) => x.voice);
        const how = !on.length ? 'Reconnecting' : on.map((x) => (!p.state.item ? '' : x.watching ? STATUS[x.status] : 'Chat only') || DEVICE[x.device]).join(', ');
        return (
          <div key={u} className="pp__person">
            <Avatar user={u} name={m.name} off={!on.length} />
            <span className="pp__who">
              <b>
                {m.name} {u === p.info.host && <ICrown />}
              </b>
              <small>{how}{talk && `, ${talk.voice!.muted ? 'muted' : talk.voice!.cam ? 'on camera' : 'in voice chat'}${voice.relayed.includes(talk.id) ? ' through the server' : ''}`}</small>
              {talk && voice.status === 'on' && u !== mine && (
                <input type="range" className="pp__vol" min={0} max={2} step={0.05} defaultValue={personVolume(u)} onChange={(e) => setPersonVolume(u, Number(e.target.value))} aria-label={`Volume of ${m.name}`} title={`Volume of ${m.name}`} />
              )}
            </span>
            {host && u !== p.info.host && (
              <>
                {!!on.length && (
                  <button className="pm__link" onClick={() => send({ t: 'host', user: u })}>
                    Make host
                  </button>
                )}
                <button className="pm__link" onClick={() => send({ t: 'kick', user: u })}>
                  Remove
                </button>
              </>
            )}
          </div>
        );
      })}
      {host && (
        <>
          <label className="pp__set">
            <input type="checkbox" checked={!p.info.hostOnly} onChange={(e) => changeSettings({ hostOnly: !e.target.checked })} />
            Everyone can pause and skip
          </label>
          <label className="pp__set">
            <input type="checkbox" checked={p.info.wait} onChange={(e) => changeSettings({ wait: e.target.checked })} />
            Wait when someone is buffering
          </label>
        </>
      )}
      <div className="pp__leave">
        <button className="btn" onClick={leaveParty}>
          Leave party
        </button>
        {host && users.length > 1 && (
          <button className="btn btn--danger" onClick={endParty}>
            End for everyone
          </button>
        )}
      </div>
    </div>
  );
}

function Line({ e, prev, me }: { e: LogEntry; prev?: LogEntry; me?: string }) {
  if (e.text === undefined) return <p className="pp__ev">{eventText(e)}</p>;
  const same = prev?.text !== undefined && prev.user === e.user && e.at - prev.at < 120_000;
  return (
    <div className={`pp__msg ${e.user === me ? 'pp__msg--me' : ''} ${same ? 'pp__msg--same' : ''}`}>
      {!same && <Avatar user={e.user} name={e.name} />}
      <div>
        {!same && <b>{e.name}</b>}
        <span>{e.text}</span>
      </div>
    </div>
  );
}

/** The next video opens a new player. The panel should look as it was left, with the message someone was typing. */
const left = { tab: 'chat' as 'chat' | 'queue', text: '' };

/** Everything about the party except the video: who is here, invite, chat and reactions. */
export function PartyPanel({ party, onClose, movie }: { party: Party; onClose?: () => void; movie?: MovieVolume }) {
  const [text, setText] = useState(left.text);
  const [people, setPeople] = useState(false);
  const [tab, setTab] = useState(party.state.item ? left.tab : 'queue');
  useEffect(() => void Object.assign(left, { tab, text }), [tab, text]);
  const voice = useVoice();
  const cams = voice.status === 'on' && (voice.cam === 'on' || party.members.some((m) => m.voice?.cam));
  const list = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const me = party.members.find((m) => m.id === party.me)?.user;
  const users = [...new Map(party.members.map((m) => [m.user, m])).values()];
  const online = (u: string) => party.members.some((m) => m.user === u && m.online);
  const last = party.log[party.log.length - 1]?.id;
  // stay at the newest message, unless the person scrolled up to read
  useEffect(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [last, people, tab]);
  // on phones the keyboard covers the bottom of the page, so fit into what is left above it
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const fit = () => {
      document.documentElement.style.setProperty('--seen', `${Math.round(vv.height)}px`);
      if (stick.current && list.current) list.current.scrollTop = list.current.scrollHeight;
    };
    vv.addEventListener('resize', fit);
    return () => {
      vv.removeEventListener('resize', fit);
      document.documentElement.style.removeProperty('--seen');
    };
  }, []);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    // while reconnecting the message would be lost, so keep it in the box
    if (!text.trim() || party.status !== 'on') return;
    send({ t: 'chat', text });
    stick.current = true;
    setText('');
  };
  return (
    <aside className={`pp ${cams ? 'pp--cams' : ''}`} aria-label="Watch party" onMouseMove={(e) => e.stopPropagation()}>
      <div className="pp__head">
        <IParty />
        <h3>Watch party</h3>
        <button className={`pp__faces ${people ? 'on' : ''}`} onClick={() => setPeople((x) => !x)} aria-expanded={people} aria-label={`People and settings, ${users.length} here`}>
          {users.slice(0, 4).map((m) => (
            <Avatar key={m.user} user={m.user} name={m.name} off={!online(m.user)} />
          ))}
          {users.length > 4 && <span className="pp__more">+{users.length - 4}</span>}
          <span className="pp__chev" />
        </button>
        {onClose && (
          <button className="pp__x" onClick={onClose} aria-label="Hide chat">
            <IClose />
          </button>
        )}
      </div>
      {people && <People p={party} />}
      <Invite code={party.info.code} big={users.length < 2 && (tab === 'chat' || !party.state.item)} />
      <VoiceBar party={party} movie={movie} />
      <div className="pp__tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'chat'} onClick={() => setTab('chat')}>
          Chat
        </button>
        <button role="tab" aria-selected={tab === 'queue'} onClick={() => setTab('queue')}>
          Up next{party.queue.length > 0 && <i>{party.queue.length}</i>}
        </button>
      </div>
      {tab === 'queue' ? <PartyQueue party={party} me={me} /> : <>
      <div
        className="pp__log"
        ref={list}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
      >
        {party.log.map((e, i) => (
          <Line key={e.id} e={e} prev={party.log[i - 1]} me={me} />
        ))}
      </div>
      <div className="pp__foot">
      <PartyReacts />
      <form className="pp__form" onSubmit={submit}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          // typing must not pause the movie or jump around in it
          onKeyDown={(e) => {
            e.nativeEvent.stopPropagation();
            if (e.key === 'Escape') e.currentTarget.blur();
          }}
          maxLength={CHAT_MAX}
          placeholder={party.status === 'on' ? 'Say something' : 'Reconnecting'}
          aria-label="Message"
          enterKeyHint="send"
          autoComplete="off"
        />
        <button className="btn btn--grad" disabled={!text.trim() || party.status !== 'on'}>
          Send
        </button>
      </form>
      </div>
      </>}
    </aside>
  );
}
