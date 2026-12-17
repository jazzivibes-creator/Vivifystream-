import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { HAS_BACKEND, supabase } from '../../lib/supabase';

interface AuthState {
  session: Session | null;
  user: User | null;
  /** True until the stored session has been read. */
  loading: boolean;
  /** True after someone opens a password-reset link; show the new-password form. */
  passwordRecovery: boolean;
  finishRecovery: () => void;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

/** The one place that listens to Supabase Auth. Everything else reads from here. */
export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(HAS_BACKEND);
  const [passwordRecovery, setPasswordRecovery] = useState(false);

  useEffect(() => {
    if (!HAS_BACKEND) return;
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) { setSession(data.session); setLoading(false); }
    });
    // Keep this callback free of other Supabase calls; it only updates state.
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true);
      if (event === 'SIGNED_OUT') setPasswordRecovery(false);   // also fires if a refresh token is rejected
    });
    return () => { active = false; sub.subscription.unsubscribe(); };
  }, []);

  const finishRecovery = useCallback(() => setPasswordRecovery(false), []);
  const signOut = useCallback(async () => { await supabase.auth.signOut(); }, []);

  const value = useMemo<AuthState>(
    () => ({ session, user: session?.user ?? null, loading, passwordRecovery, finishRecovery, signOut }),
    [session, loading, passwordRecovery, finishRecovery, signOut],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}
