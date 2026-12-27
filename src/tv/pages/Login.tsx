import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { authenticate, publicInfo, quickConnectAuth, quickConnectInitiate, quickConnectState, setCurrentSession } from '../../api/jellyfin';
import { seerr } from '../../api/seerr';
import { useAuth } from '../../lib/auth';
import { useAutoFocus } from '../focus';
import { useKeys } from '../keys';
import { changeServer } from '../platform';
import { Keyboard } from '../ui';

export function Login() {
  const [byPassword, setByPassword] = useState(false);
  return <div className="login">{byPassword ? <Password back={() => setByPassword(false)} /> : <QuickConnect usePassword={() => setByPassword(true)} />}</div>;
}

function QuickConnect({ usePassword }: { usePassword: () => void }) {
  const { signIn } = useAuth();
  const info = useQuery({ queryKey: ['public-info'], queryFn: publicInfo, retry: false });
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const timer = useRef(0);
  const run = useRef(0);

  const start = useCallback(async () => {
    const me = ++run.current;
    window.clearInterval(timer.current);
    setErr('');
    setCode('');
    try {
      const r = await quickConnectInitiate();
      if (me !== run.current) return;
      setCode(r.Code);
      timer.current = window.setInterval(async () => {
        try {
          if (!(await quickConnectState(r.Secret)).Authenticated || me !== run.current) return;
          window.clearInterval(timer.current);
          const a = await quickConnectAuth(r.Secret);
          signIn({ token: a.AccessToken, userId: a.User.Id, userName: a.User.Name }, true);
        } catch (e) {
          // the server forgets a code after a while (404): get a fresh one
          if (me === run.current && (e as { status?: number }).status) start();
        }
      }, 3000);
    } catch (e) {
      if (me === run.current) setErr((e as { status?: number }).status ? 'Quick Connect is turned off on this server.' : "Can't reach the server.");
    }
  }, [signIn]);
  useEffect(() => {
    start();
    return () => {
      run.current++;
      window.clearInterval(timer.current);
    };
  }, [start]);
  useAutoFocus();

  return (
    <div className="login__box">
      <img src="/icon.svg?v=2" alt="" />
      <h1>{info.data?.ServerName ?? "Vig's Server"}</h1>
      <p>On your phone or computer, open Vigfin, then your profile picture, then Quick Connect, and type this code:</p>
      <div className="code">{code || (err ? '' : '······')}</div>
      {err && <p className="err">{err}</p>}
      <div data-row>
        <button className="btn" onClick={usePassword} data-autofocus>
          Use a password
        </button>
        <button className="btn" onClick={start}>
          New code
        </button>
        {changeServer && (
          <button className="btn" onClick={changeServer}>
            Change server
          </button>
        )}
      </div>
    </div>
  );
}

function Password({ back }: { back: () => void }) {
  const { signIn } = useAuth();
  const [step, setStep] = useState<'user' | 'pw'>('user');
  const [user, setUser] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useAutoFocus(step);
  useKeys((a) => {
    if (a !== 'back') return false;
    if (step === 'pw') setStep('user');
    else back();
    return true;
  });
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setErr('');
    try {
      const r = await authenticate(user.trim(), pw);
      const s = { token: r.AccessToken, userId: r.User.Id, userName: r.User.Name };
      setCurrentSession(s);
      await seerr.login(user.trim(), pw).catch(() => {});
      signIn(s, true);
    } catch (e) {
      setErr((e as { status?: number }).status === 401 ? 'Wrong username or password.' : "Can't sign in right now.");
      setBusy(false);
    }
  };
  return (
    <div className="login__box">
      <h1>Sign in</h1>
      <div className={`field ${step === 'user' ? 'field--on' : ''}`}>{user || <i>Username</i>}</div>
      <div className={`field ${step === 'pw' ? 'field--on' : ''}`}>{pw ? '•'.repeat(pw.length) : <i>Password</i>}</div>
      {err && <p className="err">{err}</p>}
      {step === 'user' ? (
        <Keyboard key="u" secure value={user} onChange={setUser} onDone={() => user.trim() && setStep('pw')} doneLabel="Next" />
      ) : (
        <Keyboard key="p" secure value={pw} onChange={setPw} onDone={submit} doneLabel={busy ? 'Wait' : 'Sign in'} />
      )}
    </div>
  );
}
