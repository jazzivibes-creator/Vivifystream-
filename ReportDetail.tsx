import React, { useCallback, useEffect, useState } from 'react';
import * as api from '../lib/api';
import { supabase } from '../lib/supabase';

// Everything below is user-written text. React escapes it; never switch to dangerouslySetInnerHTML.

const useSignedUrl = (path?: string | null) => {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!path) { setUrl(null); return; }
    supabase.storage.from('status-media').createSignedUrl(path, 300).then(({ data }) => setUrl(data?.signedUrl ?? null));
  }, [path]);
  return url;
};

const StatusEvidence: React.FC<{ caption?: string; mediaPath?: string }> = ({ caption, mediaPath }) => {
  const url = useSignedUrl(mediaPath);
  return (
    <div className="flex flex-col gap-2">
      {caption && <p className="whitespace-pre-wrap">{caption}</p>}
      {mediaPath && (url
        ? (/\.mp4$/.test(mediaPath) ? <video src={url} controls className="max-h-80 rounded-lg" /> : <img src={url} alt="Reported media" className="max-h-80 rounded-lg" />)
        : <p className="text-sm text-slate-500">The file is no longer available.</p>)}
    </div>
  );
};

const Evidence: React.FC<{ d: api.Detail }> = ({ d }) => {
  const s = d.report.snapshot;
  if (!s) return <p className="text-sm text-slate-500">{d.report.evidence_purged_at ? 'The saved evidence was deleted after the retention period. Only the summary is kept.' : 'No evidence was saved.'}</p>;
  if (d.report.target_type === 'message' && Array.isArray(s)) {
    return (
      <ul className="flex flex-col gap-1.5">
        {s.map(m => (
          <li key={m.id} className={`rounded-lg p-2.5 text-sm ${m.reported ? 'bg-rose-500/15 ring-1 ring-rose-400/50' : 'bg-slate-800'}`}>
            <span className="block text-xs text-slate-400">{m.sender_id === d.target.id ? d.target.username : d.reporter.username} · {new Date(m.created_at).toLocaleString()}{m.reported && ' · reported'}</span>
            <span className="whitespace-pre-wrap">{m.body}</span>
          </li>
        ))}
      </ul>
    );
  }
  if (Array.isArray(s)) return null;
  if (d.report.target_type === 'status') return <StatusEvidence caption={s.caption} mediaPath={s.media_path} />;
  if (d.report.target_type === 'stream') return <p>{s.title} <span className="text-slate-400">({s.category}{s.is_live ? ', live now' : ''})</span></p>;
  return <p><b>{s.username}</b>{s.bio && <span className="block whitespace-pre-wrap text-slate-300">{s.bio}</span>}</p>;
};

export const ReportDetail: React.FC<{ id: string; role: api.Role; onChanged: () => void }> = ({ id, role, onChanged }) => {
  const [d, setD] = useState<api.Detail | null>(null);
  const [note, setNote] = useState('');
  const [warnText, setWarnText] = useState('');
  const [hours, setHours] = useState('24');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setD(await api.reportDetail(id)); } catch (e) { setError((e as Error).message); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const act = async (label: string, fn: () => Promise<void>, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true); setError(null); setDone(null);
    try { await fn(); setDone(label); setNote(''); setWarnText(''); await load(); onChanged(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  if (!d) return <p className={error ? 'text-rose-400' : 'text-slate-400'}>{error ?? 'Loading…'}</p>;
  const r = d.report;
  const noteOk = note.trim().length >= 3;
  const hoursValue = hours === 'perm' ? null : Number(hours);
  const btn = 'rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-40';

  return (
    <article className="flex flex-col gap-4 text-slate-100">
      <header>
        <p className="text-xs uppercase text-slate-400">{r.target_type} report · {new Date(r.created_at).toLocaleString()} · <b>{r.status}</b></p>
        <h2 className="text-xl font-bold">{d.target.username} {d.suspended && <span className="rounded bg-rose-500/20 px-2 text-sm text-rose-300">suspended</span>}</h2>
        <p className="text-sm text-slate-300">Reported by {d.reporter.username}: “{r.reason}”</p>
        {r.resolution && <p className="mt-1 text-sm text-cyan-300">Resolution: {r.resolution}</p>}
      </header>

      <section aria-label="Evidence" className="rounded-xl bg-slate-900 p-3.5">
        <h3 className="mb-2 text-sm font-semibold text-slate-400">Evidence (as it was when reported)</h3>
        <Evidence d={d} />
      </section>

      <section aria-label="Account history" className="grid gap-3 rounded-xl bg-slate-900 p-3.5 text-sm md:grid-cols-2">
        <div>
          <h3 className="mb-1 font-semibold text-slate-400">Account</h3>
          <p>Joined {new Date(d.target.created_at).toLocaleDateString()}{d.target.is_verified === 'verified' && ' · verified creator'}</p>
          {d.target.bio && <p className="whitespace-pre-wrap text-slate-300">{d.target.bio}</p>}
          <h3 className="mb-1 mt-3 font-semibold text-slate-400">Other reports ({d.other_reports.length})</h3>
          {d.other_reports.length === 0 ? <p className="text-slate-500">None</p> : <ul>{d.other_reports.map(o => <li key={o.id} className="text-slate-300">{o.type}: {o.reason} <span className="text-slate-500">({o.status})</span></li>)}</ul>}
        </div>
        <div>
          <h3 className="mb-1 font-semibold text-slate-400">Past actions</h3>
          {d.history.length === 0 ? <p className="text-slate-500">None</p> : <ul>{d.history.map((h, i) => <li key={i} className="text-slate-300">{h.action} by {h.moderator}, {new Date(h.created_at).toLocaleDateString()}{h.reason && <span className="text-slate-500"> — {h.reason}</span>}</li>)}</ul>}
        </div>
      </section>

      <section aria-label="Actions" className="flex flex-col gap-3 rounded-xl bg-slate-900 p-3.5">
        <h3 className="text-sm font-semibold text-slate-400">Actions (all are logged)</h3>
        <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} maxLength={500} placeholder="Note for the record (required, min 3 characters)"
          className="rounded-lg bg-slate-800 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-cyan-300" />
        <div className="flex flex-wrap gap-2">
          {r.status === 'open' && (
            <button disabled={busy || !noteOk} className={`${btn} bg-slate-700`} onClick={() => act('Report dismissed.', () => api.dismiss(id, note))}>Dismiss</button>
          )}
          {r.target_type !== 'user' && (
            <button disabled={busy || !noteOk} className={`${btn} bg-amber-400 text-slate-950`}
              onClick={() => act('Content removed. The person was notified.', () => api.removeContent(id, note), `Remove this ${r.target_type}? The person will be notified.`)}>Remove content</button>
          )}
        </div>

        <div className="flex flex-col gap-2 border-t border-slate-800 pt-3">
          <textarea value={warnText} onChange={e => setWarnText(e.target.value)} rows={2} maxLength={500} placeholder="Warning shown to the person"
            className="rounded-lg bg-slate-800 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-cyan-300" />
          <button disabled={busy || warnText.trim().length < 3} className={`${btn} w-fit bg-cyan-300 text-slate-950`}
            onClick={() => act('Warning sent.', () => api.warn(d.target.id, warnText, id), `Send this warning to ${d.target.username}?`)}>Send warning</button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
          <select value={hours} onChange={e => setHours(e.target.value)} aria-label="Suspension length" className="rounded-lg bg-slate-800 px-3 py-2 text-sm">
            <option value="24">24 hours</option><option value="72">3 days</option><option value="168">7 days</option>
            <option value="720" disabled={role !== 'admin'}>30 days (admin)</option>
            <option value="perm" disabled={role !== 'admin'}>Permanent (admin)</option>
          </select>
          <button disabled={busy || !noteOk} className={`${btn} bg-rose-500`}
            onClick={() => act('Account suspended.', () => api.suspend(d.target.id, hoursValue, note, id),
              `Suspend ${d.target.username} (${hours === 'perm' ? 'permanently' : `${hours} hours`})? They are signed out immediately.`)}>Suspend account</button>
          {d.suspended && role === 'admin' && (
            <button disabled={busy || !noteOk} className={`${btn} bg-slate-700`}
              onClick={() => act('Suspension lifted.', () => api.unsuspend(d.target.id, note), `Lift the suspension on ${d.target.username}?`)}>Lift suspension</button>
          )}
        </div>
        {done && <p role="status" className="text-sm text-cyan-300">{done}</p>}
        {error && <p role="alert" className="text-sm text-rose-400">{error}</p>}
      </section>
    </article>
  );
};
