import React, { useState } from 'react';
import { isRateLimited, RATE_MESSAGE } from '../lib/errors';

export interface SafetyTarget {
  userId: string;
  username: string;
  type: 'user' | 'message' | 'status' | 'stream';
  id?: string;               // id of the message, status or stream being reported
  onBlocked?: () => void;    // for example, close the chat after blocking
}

const categories = ['Spam', 'Harassment or bullying', 'Inappropriate content', 'Something else'];
const noun = { user: 'account', message: 'message', status: 'status', stream: 'stream' } as const;

export const SafetySheet: React.FC<{
  target: SafetyTarget;
  onClose: () => void;
  onBlock: () => Promise<void>;
  onReport: (category: string, details: string) => Promise<void>;
}> = ({ target, onClose, onBlock, onReport }) => {
  const [step, setStep] = useState<'menu' | 'report' | 'block' | 'done'>('menu');
  const [category, setCategory] = useState<string | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneText, setDoneText] = useState('');

  const run = async (action: () => Promise<void>, success: string, fail: string) => {
    setBusy(true); setError(null);
    try { await action(); setDoneText(success); setStep('done'); }
    catch (e) { setError(isRateLimited(e) ? RATE_MESSAGE : fail); }
    finally { setBusy(false); }
  };

  const row = 'w-full rounded-xl bg-slate-800 py-3 text-center';
  return (
    <div role="dialog" aria-label={`Options for ${target.username}`} className="fixed inset-0 z-50 flex items-end bg-black/60" onClick={onClose}>
      <div className="mx-auto flex w-full max-w-md flex-col gap-2.5 rounded-t-3xl bg-slate-900 p-5" onClick={e => e.stopPropagation()}>
        {step === 'menu' && (<>
          <button className={row} onClick={() => setStep('report')}>Report this {noun[target.type]}</button>
          <button className={`${row} text-rose-400`} onClick={() => setStep('block')}>Block {target.username}</button>
          <button className="py-2 text-slate-400" onClick={onClose}>Cancel</button>
        </>)}

        {step === 'report' && (<>
          <h3 className="text-lg font-semibold">What is wrong?</h3>
          <div className="flex flex-col gap-2">
            {categories.map(c => (
              <button key={c} aria-pressed={c === category} onClick={() => setCategory(c)}
                className={`rounded-xl py-2.5 text-sm ${c === category ? 'bg-cyan-300 font-semibold text-slate-950' : 'bg-slate-800'}`}>{c}</button>
            ))}
          </div>
          <textarea value={details} onChange={e => setDetails(e.target.value)} maxLength={400} rows={3} placeholder="Add details (optional)"
            className="rounded-xl bg-slate-800 px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-cyan-300" />
          {error && <p role="alert" className="text-sm text-rose-400">{error}</p>}
          <button disabled={!category || busy} className="rounded-xl bg-cyan-300 py-3 font-semibold text-slate-950 disabled:opacity-40"
            onClick={() => run(() => onReport(category!, details.trim()), 'Thanks. We will review your report.', 'Could not send the report. Try again.')}>
            {busy ? 'Sending…' : 'Send report'}
          </button>
          <button className="py-2 text-slate-400" onClick={() => setStep('menu')}>Back</button>
        </>)}

        {step === 'block' && (<>
          <h3 className="text-lg font-semibold">Block {target.username}?</h3>
          <p className="text-sm text-slate-400">They will not be able to message you, and you will not see them in your lists. You can unblock them in Profiles.</p>
          {error && <p role="alert" className="text-sm text-rose-400">{error}</p>}
          <button disabled={busy} className="rounded-xl bg-rose-500 py-3 font-semibold disabled:opacity-40"
            onClick={() => run(onBlock, `${target.username} is blocked.`, 'Could not block this account. Try again.')}>
            {busy ? 'Blocking…' : `Block ${target.username}`}
          </button>
          <button className="py-2 text-slate-400" onClick={() => setStep('menu')}>Back</button>
        </>)}

        {step === 'done' && (<>
          <p role="status" className="py-2 text-center">{doneText}</p>
          <button className="rounded-xl bg-slate-800 py-3" onClick={onClose}>Close</button>
        </>)}
      </div>
    </div>
  );
};
