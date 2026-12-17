import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

/** Blocks the dashboard until the session has a verified authenticator-app code (aal2). The database enforces this too. */
export const MfaGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<'loading' | 'enroll' | 'challenge' | 'ok'>('loading');
  const [factorId, setFactorId] = useState('');
  const [qr, setQr] = useState('');
  const [secret, setSecret] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const check = useCallback(async () => {
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel === 'aal2') return setState('ok');
    const { data: factors } = await supabase.auth.mfa.listFactors();
    const verified = factors?.totp.find(f => f.status === 'verified');
    if (verified) { setFactorId(verified.id); return setState('challenge'); }
    for (const f of factors?.all ?? []) if (f.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: f.id });
    const { data, error: e } = await supabase.auth.mfa.enroll({ factorType: 'totp' });
    if (e || !data) { setError('Could not start two-factor setup. Reload and try again.'); return; }
    setFactorId(data.id); setQr(data.totp.qr_code); setSecret(data.totp.secret); setState('enroll');
  }, []);
  useEffect(() => { check(); }, [check]);

  const verify = async () => {
    setBusy(true); setError(null);
    const { data: ch, error: e1 } = await supabase.auth.mfa.challenge({ factorId });
    const { error: e2 } = e1 || !ch ? { error: e1 } : await supabase.auth.mfa.verify({ factorId, challengeId: ch.id, code: code.trim() });
    setBusy(false);
    if (e1 || e2) { setError('That code did not work. Check the time on your phone and try again.'); setCode(''); return; }
    await check();
  };

  if (state === 'ok') return <>{children}</>;
  if (state === 'loading') return <p className="p-6 text-slate-400">{error ?? 'Checking security…'}</p>;
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-3 p-6 text-slate-100">
      <h1 className="text-xl font-bold">{state === 'enroll' ? 'Set up two-factor sign-in' : 'Enter your code'}</h1>
      {state === 'enroll' && (<>
        <p className="text-sm text-slate-400">Scan this with an authenticator app (1Password, Google Authenticator, Authy), then enter the 6-digit code.</p>
        <img src={qr} alt="QR code for your authenticator app" className="h-44 w-44 rounded-lg bg-white p-2" />
        <p className="break-all text-xs text-slate-500">Or enter this key manually: {secret}</p>
      </>)}
      <input value={code} onChange={e => setCode(e.target.value)} inputMode="numeric" maxLength={6} placeholder="6-digit code" autoComplete="one-time-code"
        className="rounded-lg bg-slate-900 px-3.5 py-2.5 tracking-widest outline-none focus:ring-2 focus:ring-cyan-300" />
      {error && <p role="alert" className="text-sm text-rose-400">{error}</p>}
      <button onClick={verify} disabled={busy || code.trim().length !== 6} className="rounded-lg bg-cyan-300 py-2.5 font-semibold text-slate-950 disabled:opacity-40">
        {busy ? 'Checking…' : 'Verify'}
      </button>
      <button onClick={() => supabase.auth.signOut()} className="py-1 text-sm text-slate-400">Sign out</button>
    </main>
  );
};
