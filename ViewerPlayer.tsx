import React, { useEffect, useState } from 'react';
import { LiveKitRoom, RoomAudioRenderer } from '@livekit/components-react';
import { LiveStream } from '../../types';
import { fetchLiveKitSession, LiveKitSession } from '../../lib/livekit';
import { HAS_BACKEND } from '../../lib/supabase';
import { VideoStage } from '../../components/VideoStage';

export const ViewerPlayer: React.FC<{ stream: LiveStream; onClose: () => void }> = ({ stream, onClose }) => {
  const [session, setSession] = useState<LiveKitSession | null>(null);
  const [error, setError] = useState<string | null>(
    HAS_BACKEND ? null : 'Streaming needs your Supabase and LiveKit keys. Add them to start watching.');

  useEffect(() => {
    if (!HAS_BACKEND) return;
    fetchLiveKitSession(stream.id, 'viewer').then(setSession).catch(e => setError(e.message));
  }, [stream.id]);

  return (
    <div role="dialog" aria-label={stream.title} className="fixed inset-0 z-30 flex flex-col bg-slate-950">
      <div className="flex items-center justify-between p-4">
        <b>{stream.title}</b>
        <button onClick={onClose} className="rounded-full bg-slate-900 px-4 py-1.5 text-sm">Close</button>
      </div>
      <div className="flex-1 bg-black">
        {error && <p className="p-6 text-center text-slate-300">{error}</p>}
        {session && (
          <LiveKitRoom serverUrl={session.url} token={session.token} connect video={false} audio={false}
            onDisconnected={onClose} className="h-full">
            <VideoStage />
            <RoomAudioRenderer />
          </LiveKitRoom>
        )}
      </div>
    </div>
  );
};
