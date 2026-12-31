import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router-dom';
import { castTargets, playOn } from '../api/playback';
import { hasAirPlay } from '../lib/airplay';
import { useBack } from '../lib/back';
import { getParty } from '../lib/party';
import { showMessage } from '../lib/remote';
import { getTvTarget, setTvTarget, type TvTarget } from '../lib/tvTarget';
import { Spinner } from './Status';

/**
 * In front of the player. With a TV chosen in the menu bar, the video starts there and this page goes back to where it
 * was. Decided once: whatever follows in an open player stays in it.
 * Links with the state `here` always open on this device. Over AirPlay the player itself does the work.
 */
export function PlayRoute({ children }: { children: ReactNode }) {
  const { state } = useLocation();
  const [target, setTarget] = useState(() => (hasAirPlay || state?.here || getParty().status !== 'off' ? null : getTvTarget()));
  return target ? <Send target={target} here={() => setTarget(null)} /> : children;
}

function Send({ target, here }: { target: TvTarget; here: () => void }) {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const ticks = Number(params.get('t') ?? 0);
  const leave = useBack();
  const [error, setError] = useState('');
  const left = useRef(false);

  const send = useCallback(async () => {
    setError('');
    try {
      // the TV most recently used first, in case it left an old session behind
      const tv = (await castTargets()).filter((t) => t.DeviceId === target.id).sort((a, b) => (b.LastActivityDate ?? '').localeCompare(a.LastActivityDate ?? ''))[0];
      if (left.current) return;
      if (!tv) return setError(`${target.name} isn't open. Open Vigfin on it, signed in as you, then try again.`);
      await playOn(tv.Id, id, ticks);
      if (left.current) return;
      showMessage(undefined, `Playing on ${target.name}`, 5000);
      leave();
    } catch {
      if (!left.current) setError(`Couldn't reach ${target.name}.`);
    }
  }, [id, ticks, target, leave]);

  const sent = useRef(false);
  useEffect(() => {
    left.current = false;
    if (!sent.current) void send();
    sent.current = true;
    return () => void (left.current = true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!error) return <Spinner full />;
  return (
    <div className="player__error" role="alert">
      <p>{error}</p>
      <button className="btn btn--grad" onClick={send}>
        Try again
      </button>
      <button
        className="btn"
        onClick={() => {
          setTvTarget(null);
          here();
        }}
      >
        Play here
      </button>
      <button className="btn" onClick={leave}>
        Back
      </button>
    </div>
  );
}
