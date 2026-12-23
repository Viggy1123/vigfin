import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { castTargets, playOn, type CastTarget } from '../api/playback';

/** Safari only: Apple gives no other browser a way to start AirPlay. */
export const hasAirPlay = 'webkitShowPlaybackTargetPicker' in HTMLVideoElement.prototype;
const isMac = /Macintosh/.test(navigator.userAgent);

/** navigator.clipboard only exists on HTTPS pages, and at home this app is plain HTTP. */
async function copyText(text: string) {
  if (navigator.clipboard) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  const t = document.createElement('textarea');
  t.value = text;
  t.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(t);
  t.select();
  const ok = document.execCommand('copy');
  t.remove();
  return ok;
}

/** "Play on a TV" menu for browsers without AirPlay: TVs with Vigfin open, plus a way over to Safari. */
export function TvPicker({ itemId, ticks, onSent }: { itemId: string; ticks: () => number; onSent: (t: CastTarget) => void }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const targets = useQuery({ queryKey: ['cast-targets'], queryFn: castTargets, refetchInterval: 4000, staleTime: 0, gcTime: 0 });

  const send = async (t: CastTarget) => {
    setBusy(t.Id);
    setError('');
    try {
      await playOn(t.Id, itemId, ticks());
      onSent(t);
    } catch {
      setError(`Couldn't reach ${t.DeviceName}. Check that it is still open there.`);
      setBusy('');
    }
  };
  const copy = async () => {
    const u = new URL(`/play/${itemId}`, location.origin);
    u.searchParams.set('t', String(ticks()));
    const ok = await copyText(u.href).catch(() => false);
    if (ok) setCopied(true);
    else setError("The link couldn't be copied. Copy it from the address bar instead.");
  };

  return (
    <>
      <h3>Play on a TV</h3>
      {targets.data?.map((t) => (
        <button className="pm__opt" key={t.Id} disabled={!!busy} onClick={() => send(t)}>
          {t.DeviceName}
          <span className="pm__val">{busy === t.Id ? 'Sending…' : t.Client}</span>
        </button>
      ))}
      {targets.isPending && <p className="pm__none">Looking for TVs…</p>}
      {targets.isError && <p className="pm__none">The server couldn't list your TVs.</p>}
      {targets.data?.length === 0 && <p className="pm__none">Open Vigfin on the TV, signed in as you, and it shows up here.</p>}
      {isMac && (
        <>
          <h3>AirPlay</h3>
          <p className="pm__none">Apple only allows AirPlay from Safari. Open this link there to carry on from the same spot.</p>
          <button className="pm__opt" onClick={copy}>
            {copied ? 'Copied. Paste it into Safari' : 'Copy link for Safari'}
          </button>
        </>
      )}
      {error && <p className="pm__none" role="alert">{error}</p>}
    </>
  );
}
