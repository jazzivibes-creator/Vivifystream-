import React, { useState } from 'react';
import { LiveKitRoom } from '@livekit/components-react';
import { supabase } from '../../lib/supabase';
import { fetchLiveKitSession, LiveKitSession } from '../../lib/livekit';
import { categories } from '../../data/mock';
import { VideoStage } from '../../components/VideoStage';

export const GoLiveScreen: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(categories[1]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<{ streamId: string; session: LiveKitSession } | null>(null);

  const start = async () => {
    setBusy(true); setError(null);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Sign in to go live.');
      const { data, error: insertError } = await supabase.from('streams')
        .insert({ creator_id: user.id, title: title.trim(), category, is_live: true, started_at: new Date().toISOString() })
        .select('id').single();
      if (insertError || !data) throw new Error('Only verified creators can go live.');
      setLive({ streamId: data.id, session: await fetchLiveKitSession(data.id, 'publisher') });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const end = async () => {
    if (live) await supabase.from('streams').update({ is_live: false, ended_at: new Date().toISOString() }).eq('id', live.streamId);
    onClose();
  };

  return (
    <div role="dialog" aria-label="Go live" className="fixed inset-0 z-30 flex flex-col bg-slate-950">
      {live ? (
        <>
          <div className="flex-1 bg-black">
            <LiveKitRoom serverUrl={live.session.url} token={live.session.token} connect video audio onDisconnected={end} className="h-full">
              <VideoStage />
            </LiveKitRoom>
          </div>
          <button onClick={end} className="m-4 rounded-2xl bg-rose-500 py-3 font-semibold">End stream</button>
        </>
      ) : (
        <div className="mx-auto flex w-full max-w-md flex-col gap-4 p-5">
          <h2 className="text-xl font-bold">Go live</h2>
          <input value={title} onChange={e => setTitle(e.target.value)} maxLength={80} placeholder="Stream title"
            className="rounded-xl bg-slate-900 px-4 py-3 outline-none focus:ring-2 focus:ring-fuchsia-400" />
          <div className="flex flex-wrap gap-2">
            {categories.filter(c => c !== 'All').map(c => (
              <button key={c} onClick={() => setCategory(c)} aria-pressed={c === category}
                className={`rounded-full px-4 py-1.5 text-sm ${c === category ? 'bg-fuchsia-400 font-semibold text-slate-950' : 'bg-slate-900'}`}>{c}</button>
            ))}
          </div>
          {error && <p className="text-sm text-rose-400">{error}</p>}
          <button onClick={start} disabled={busy || !title.trim()}
            className="rounded-2xl bg-fuchsia-400 py-3 font-semibold text-slate-950 disabled:opacity-40">
            {busy ? 'Starting…' : 'Start streaming'}
          </button>
          <button onClick={onClose} className="py-2 text-slate-400">Cancel</button>
        </div>
      )}
    </div>
  );
};
