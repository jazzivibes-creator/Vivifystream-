import React, { useState } from 'react';
import { supabase } from '../../lib/supabase';
import { Captcha, HAS_CAPTCHA } from '../../components/Captcha';
import { authErrorMessage, passwordProblem } from '../../lib/errors';

type Mode = 'in' | 'up' | 'reset';
const USERNAME = /^[a-z0-9_.]{3,24}$/;

export const AuthScreen: React.FC = () => {
  const [mode, setMode] = useState<Mode>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; good: boolean } | null>(null);
  const [captchaToken, setCaptchaToken] = useState<string | undefined>();
  const [captchaRun, setCaptchaRun] = useState(0);   // remounts the widget for a fresh single-use token

  const submit = async () => {
    setMessage(null);
    const name = username.trim().toLowerCase();
    if (mode === 'up') {
      if (name && !USERNAME.test(name)) return setMessage({ text: 'Usernames use 3 to 24 lowercase letters, numbers, _ or .', good: false });
      const weak = passwordProblem(password);
      if (weak) return setMessage({ text: weak, good: false });
    }
    setBusy(true);
    const redirect = window.location.origin;
    const { error } =
      mode === 'in' ? await supabase.auth.signInWithPassword({ email, password, options: { captchaToken } })
      : mode === 'up' ? await supabase.auth.signUp({ email, password, options: { captchaToken, emailRedirectTo: redirect, data: name ? { username: name } : {} } })
      : await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirect, captchaToken });
    setBusy(false);
    setCaptchaToken(undefined); setCaptchaRun(n => n + 1);
    if (error) return setMessage({ text: authErrorMessage(error), good: false });
    // Same wording whether or not the email has an account, so nobody can probe who is registered.
    if (mode === 'up') setMessage({ text: 'Check your email to confirm your account, then sign in.', good: true });
    if (mode === 'reset') setMessage({ text: 'If that email has an account, a reset link is on its way.', good: true });
  };

  const switchTo = (next: Mode) => { setMode(next); setMessage(null); };
  const field = 'rounded-xl bg-slate-900 px-4 py-3 outline-none focus:ring-2 focus:ring-cyan-300';
  const title = { in: 'Welcome back', up: 'Create your account', reset: 'Reset your password' }[mode];
  const cta = { in: 'Sign in', up: 'Create account', reset: 'Send reset link' }[mode];

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-6">
      <h1 className="text-3xl font-bold tracking-tight">VibeStream</h1>
      <p className="text-slate-400">{title}</p>
      {mode === 'up' && <input value={username} onChange={e => setUsername(e.target.value)} placeholder="Username (optional)" autoCapitalize="none" autoComplete="username" className={field} />}
      <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="Email" autoComplete="email" className={field} />
      {mode !== 'reset' && (
        <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Password"
          autoComplete={mode === 'in' ? 'current-password' : 'new-password'} className={field} />
      )}
      <Captcha key={captchaRun} onToken={setCaptchaToken} />
      {message && <p role={message.good ? 'status' : 'alert'} className={`text-sm ${message.good ? 'text-cyan-300' : 'text-rose-400'}`}>{message.text}</p>}
      <button onClick={submit} disabled={busy || !email || (mode !== 'reset' && !password) || (HAS_CAPTCHA && !captchaToken)}
        className="rounded-2xl bg-cyan-300 py-3 font-semibold text-slate-950 disabled:opacity-40">
        {busy ? 'Working…' : cta}
      </button>
      {mode === 'in' && <button onClick={() => switchTo('reset')} className="text-sm text-slate-400">Forgot your password?</button>}
      <button onClick={() => switchTo(mode === 'up' ? 'in' : mode === 'reset' ? 'in' : 'up')} className="py-1 text-sm text-slate-400">
        {mode === 'in' ? 'New here? Create an account' : mode === 'up' ? 'Have an account? Sign in' : 'Back to sign in'}
      </button>
    </div>
  );
};
