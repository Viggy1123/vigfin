import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { authenticate, HttpError, publicInfo, quickConnectAuth, quickConnectEnabled, quickConnectInitiate, quickConnectState, setCurrentSession } from '../api/jellyfin';
import { seerr } from '../api/seerr';
import { useAuth } from '../lib/auth';

export function Login() {
  const { signIn } = useAuth();
  const [user, setUser] = useState('');
  const [pw, setPw] = useState('');
  const [remember, setRemember] = useState(true);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [qc, setQc] = useState<{ code: string; secret: string } | null>(null);
  const info = useQuery({ queryKey: ['public-info'], queryFn: publicInfo, retry: false });
  const qcOn = useQuery({ queryKey: ['qc-enabled'], queryFn: quickConnectEnabled, retry: false });
  const poll = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearInterval(poll.current), []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const r = await authenticate(user.trim(), pw);
      const s = { token: r.AccessToken, userId: r.User.Id, userName: r.User.Name, serverName: info.data?.ServerName };
      setCurrentSession(s);
      // Sign in to Seerr with the same credentials so requests and discover just work. Failure is non-fatal
      // and never holds up the sign-in for long.
      await Promise.race([seerr.login(user.trim(), pw).catch(() => {}), new Promise((ok) => setTimeout(ok, 6000))]);
      signIn(s, remember);
    } catch (e) {
      setErr(e instanceof HttpError && e.status === 401 ? 'Wrong username or password.' : "Can't reach the server right now. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  };

  const startQuickConnect = async () => {
    setErr('');
    try {
      const r = await quickConnectInitiate();
      setQc({ code: r.Code, secret: r.Secret });
      window.clearInterval(poll.current);
      poll.current = window.setInterval(async () => {
        try {
          if (!(await quickConnectState(r.Secret)).Authenticated) return;
          window.clearInterval(poll.current);
          const a = await quickConnectAuth(r.Secret);
          signIn({ token: a.AccessToken, userId: a.User.Id, userName: a.User.Name, serverName: info.data?.ServerName }, true);
        } catch (e) {
          if (!(e instanceof HttpError)) return; // a dropped connection: keep asking
          // the server forgets a code after a while
          window.clearInterval(poll.current);
          setQc(null);
          setErr('That code expired. Get a new one.');
        }
      }, 2500);
    } catch {
      setErr('Quick Connect is not available.');
    }
  };

  return (
    <div className="login">
      <div className="login__glow" aria-hidden />
      <form className="login__card" onSubmit={submit}>
        <img src="/icon.svg?v=2" alt="" width={44} height={44} className="login__logo" />
        <h1>Please sign in</h1>
        {info.data?.ServerName && <p className="login__server">{info.data.ServerName}</p>}
        <label>
          User
          <input value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" autoCapitalize="none" autoFocus />
        </label>
        <label>
          Password
          <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
        </label>
        <label className="check">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          <span>Remember me</span>
        </label>
        {err && <p className="error">{err}</p>}
        <button className="btn btn--grad btn--block" disabled={busy || !user}>
          {busy ? 'Signing in...' : 'Sign In'}
        </button>
      </form>
      {qcOn.data && (
        <div className="login__alt">
          {qc ? (
            <div className="login__qc">
              Enter code <b>{qc.code}</b> in Jellyfin on a signed in device (Settings, Quick Connect).
            </div>
          ) : (
            <button className="btn btn--ghost btn--block" onClick={startQuickConnect}>
              Use Quick Connect
            </button>
          )}
        </div>
      )}
    </div>
  );
}
