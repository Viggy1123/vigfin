import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, episodeLabel } from '../../api/jellyfin';
import { joinParty, leaveParty, myParties, names, peekParty, useParty, type PartySummary } from '../../lib/party';
import { useAutoFocus } from '../focus';
import { useKeys } from '../keys';

const KEYS = ['123', '456', '789', '⌫0'];

/** Join by code, or with one press when this account is already in a party on another device. */
export default function Party() {
  const nav = useNavigate();
  const party = useParty();
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const mine = useQuery({ queryKey: ['party', 'mine'], queryFn: myParties, retry: false, refetchInterval: 4000, gcTime: 0 });
  useAutoFocus();

  const join = async (c: string) => {
    setBusy(true);
    setErr('');
    try {
      const { item } = await peekParty(c);
      await joinParty(c, true);
      nav(`/play/${item}`, { replace: true });
    } catch (e) {
      setErr(e instanceof Error ? e.message : '');
      setCode('');
      setBusy(false);
    }
  };
  useEffect(() => {
    if (code.length === 6 && !busy) join(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);
  const press = (k: string) => !busy && setCode((c) => (k === '⌫' ? c.slice(0, -1) : (c + k).slice(0, 6)));
  // number buttons on the remote
  useKeys((_a, e) => {
    if (/^\d$/.test(e.key)) return press(e.key), true;
    if (e.keyCode === 8 && code) return press('⌫'), true;
    return false;
  });

  if (party.status === 'on' || party.status === 'lost')
    return (
      <div className="page">
        <h1>Watch party</h1>
        <p className="set__p">
          You are in party {party.info.code} with {names([...new Set(party.members.filter((m) => m.online && m.id !== party.me).map((m) => m.name))]) || 'nobody else yet'}.
        </p>
        <div data-row className="set">
          <button className="btn" data-autofocus onClick={() => nav(`/play/${party.state.item}`)}>
            Back to it
          </button>
          <button className="btn" onClick={leaveParty}>
            Leave
          </button>
        </div>
      </div>
    );
  return (
    <div className="page">
      <h1>Watch party</h1>
      <p className="set__p">Type the code a friend gave you. To start a party yourself, open a movie or episode and choose Watch party.</p>
      {mine.data?.map((r) => (
        <Mine key={r.code} r={r} onJoin={() => join(r.code)} />
      ))}
      <div className="code pcode">{(code + '······').slice(0, 6)}</div>
      {err && <p className="err">{err}</p>}
      <div className="kb pkb">
        {KEYS.map((l, i) => (
          <div className="kb__line" data-row key={l}>
            {[...l].map((k) => (
              <button key={k} className="key" data-autofocus={i === 1 && k === '5' ? '' : undefined} onClick={() => press(k)} aria-label={k === '⌫' ? 'Delete' : k}>
                {k}
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function Mine({ r, onJoin }: { r: PartySummary; onJoin: () => void }) {
  const it = useQuery({ queryKey: ['item', r.item], queryFn: () => api.item(r.item) }).data;
  return (
    <div data-row className="set">
      <button className="btn" onClick={onJoin}>
        Join {names(r.names)}: {it ? (it.Type === 'Episode' ? `${it.SeriesName} ${episodeLabel(it)}` : it.Name) : ''}
      </button>
    </div>
  );
}
