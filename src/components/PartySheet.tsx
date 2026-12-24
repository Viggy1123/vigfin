import { useEffect, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { addToQueue, control, mayControl, planParty, useParty } from '../lib/party';
import { suggestions, titleOf, toInput, useItem, whenLabel } from '../lib/partyPlan';
import { showMessage } from '../lib/remote';
import { usePartyStart } from '../lib/usePartyStart';
import { IPlay, IPlus, BClock } from './Icons';
import './party.css';

// One dialog for the whole app: what to do with this title in a watch party.
let item: string | null = null;
const subs = new Set<() => void>();
export function openPartySheet(id: string | null) {
  item = id;
  subs.forEach((f) => f());
}
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};

export function PartySheet() {
  const id = useSyncExternalStore(subscribe, () => item);
  return id ? <Sheet key={id} id={id} /> : null;
}

export function PickTime({ busy, label, start, onPick }: { busy: boolean; label: string; start?: number; onPick: (at: number) => void }) {
  const [quick] = useState(() => suggestions());
  const [value, setValue] = useState(() => toInput(start ?? quick[0].at));
  const at = new Date(value).getTime();
  const past = !(at > Date.now());
  return (
    <form
      className="psh__time"
      onSubmit={(e) => {
        e.preventDefault();
        if (!past) onPick(at);
      }}
    >
      <div className="psh__quick">
        {quick.map((q) => (
          <button key={q.label} type="button" className={`psh__chip ${q.at === at ? 'on' : ''}`} onClick={() => setValue(toInput(q.at))}>
            {q.label}
          </button>
        ))}
      </div>
      <input type="datetime-local" value={value} min={toInput(Date.now())} onChange={(e) => setValue(e.target.value)} aria-label="Day and time" required />
      <button className="btn btn--grad" disabled={busy || past}>
        {past ? 'Pick a time that is still to come' : `${label} ${whenLabel(at)}`}
      </button>
    </form>
  );
}

function Sheet({ id }: { id: string }) {
  const nav = useNavigate();
  const party = useParty();
  const it = useItem(id).data;
  const { start, busy } = usePartyStart();
  const [later, setLater] = useState(false);
  const [saving, setSaving] = useState(false);
  const close = () => openPartySheet(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && close();
    addEventListener('keydown', k);
    addEventListener('popstate', close);
    return () => {
      removeEventListener('keydown', k);
      removeEventListener('popstate', close);
    };
  }, []);
  const plan = async (at: number) => {
    setSaving(true);
    try {
      const r = await planParty(id, at);
      close();
      nav(`/party/${r.code}`);
    } catch (e) {
      showMessage(undefined, (e as Error).message, 5000);
      setSaving(false);
    }
  };
  const inParty = party.status === 'on' || party.status === 'lost';
  return (
    <div className="sp__scrim" onClick={close}>
      <div className="sp psh" role="dialog" aria-modal aria-label="Watch party" onClick={(e) => e.stopPropagation()}>
        <h2>{inParty ? 'Your watch party' : 'Watch party'}</h2>
        <p className="sp__sub">{titleOf(it)}</p>
        {inParty ? (
          <>
            <button
              className="psh__opt"
              autoFocus
              onClick={() => {
                addToQueue([id]);
                close();
                showMessage(undefined, 'Added to Up next', 2500);
              }}
            >
              <IPlus />
              <span>
                <b>Add to Up next</b>
                <small>It plays after what you are watching now.</small>
              </span>
            </button>
            {mayControl(party) && (
              <button
                className="psh__opt"
                onClick={() => {
                  close();
                  if (party.state.item !== id) control({ t: 'item', item: id, from: party.state.item });
                  nav(`/play/${id}`);
                }}
              >
                <IPlay />
                <span>
                  <b>Play it now for everyone</b>
                  <small>The party switches to this right away.</small>
                </span>
              </button>
            )}
          </>
        ) : (
          <>
            <button
              className="psh__opt"
              autoFocus
              disabled={busy}
              onClick={() => {
                close();
                void start(id);
              }}
            >
              <IPlay />
              <span>
                <b>Start now</b>
                <small>Opens paused, so friends can join first.</small>
              </span>
            </button>
            <button className="psh__opt" onClick={() => setLater((x) => !x)} aria-expanded={later}>
              <BClock />
              <span>
                <b>Plan it for later</b>
                <small>Send the invite now. It starts by itself when it's time.</small>
              </span>
            </button>
            {later && <PickTime busy={saving} label="Plan for" onPick={plan} />}
          </>
        )}
        <div className="sp__foot">
          <button className="btn" onClick={close}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
