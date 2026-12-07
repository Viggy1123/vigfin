import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { seerr, SeerrError } from '../api/seerr';
import { session } from '../api/jellyfin';

/** Current Seerr user, or null when not signed in to Seerr (or Seerr is unreachable). */
export function useSeerrUser() {
  return useQuery({
    queryKey: ['seerr', 'me'],
    queryFn: async () => {
      try {
        return await seerr.me();
      } catch (e) {
        if (e instanceof SeerrError && (e.status === 401 || e.status === 403)) return null;
        throw e;
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** Shown when the Jellyfin session exists but Seerr has no cookie yet (for example after Quick Connect). */
export function SeerrConnect() {
  const qc = useQueryClient();
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await seerr.login(session().userName, pw);
      setPw('');
      await qc.invalidateQueries({ queryKey: ['seerr'] });
    } catch {
      setErr('Seerr sign in failed. Check the password.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="seerr-connect" onSubmit={submit}>
      <p>Enter your password once to connect requests and discover (Seerr).</p>
      <div className="seerr-connect__row">
        <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Password" autoComplete="current-password" />
        <button className="btn btn--grad" disabled={busy}>
          Connect
        </button>
      </div>
      {err && <p className="error">{err}</p>}
    </form>
  );
}
