import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { loadSession, logout as jfLogout, saveSession, setCurrentSession, setUnauthorizedHandler, type Session } from '../api/jellyfin';
import { seerr } from '../api/seerr';

interface AuthCtx {
  session: Session | null;
  signIn: (s: Session, remember: boolean) => void;
  signOut: () => Promise<void>;
}
const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(() => loadSession());
  const qc = useQueryClient();

  const signIn = useCallback((s: Session, remember: boolean) => {
    qc.clear(); // nothing from whoever was signed in before
    saveSession(s, remember);
    setCurrentSession(s);
    setSession(s);
  }, [qc]);

  const signOut = useCallback(async () => {
    await Promise.all([jfLogout(), seerr.logout()]);
    saveSession(null);
    setCurrentSession(null);
    setSession(null);
    qc.clear();
  }, [qc]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      saveSession(null);
      setCurrentSession(null);
      setSession(null);
      qc.clear();
    });
  }, [qc]);

  const value = useMemo(() => ({ session, signIn, signOut }), [session, signIn, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth outside provider');
  return c;
}
