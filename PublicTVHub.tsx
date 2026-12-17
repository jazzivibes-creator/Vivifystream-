import React, { useState } from 'react';
import { LiveStream, UserProfile } from '../../types';
import { categories } from '../../data/mock';
import { compact } from '../../utils';
import { TipSheet } from './TipSheet';
import { ViewerPlayer } from './ViewerPlayer';
import { useModeration } from '../../lib/moderation';

export interface PublicTVHubProps {
  liveStreams: LiveStream[];
  creatorProfiles: UserProfile[];
  selectedCategory: string;
  onSelectCategory: (category: string) => void;
  onTipCreator: (creatorId: string, amount: number) => void;
  onGoLive?: () => void; // shown only to verified creators
}

export const PublicTVHub: React.FC<PublicTVHubProps> = ({
  liveStreams, creatorProfiles, selectedCategory, onSelectCategory, onTipCreator, onGoLive,
}) => {
  const [watching, setWatching] = useState<LiveStream | null>(null);
  const { openSafety } = useModeration();
  const [tipFor, setTipFor] = useState<UserProfile | null>(null);
  const visible = liveStreams.filter(s => selectedCategory === 'All' || s.category === selectedCategory);

  return (
    <div className="flex flex-col gap-4">
      {onGoLive && (
        <button onClick={onGoLive} className="rounded-2xl bg-fuchsia-400 py-3 font-semibold text-slate-950">Go live</button>
      )}
      <div role="tablist" className="-mx-4 flex gap-2 overflow-x-auto px-4">
        {categories.map(c => (
          <button key={c} role="tab" aria-selected={c === selectedCategory} onClick={() => onSelectCategory(c)}
            className={`shrink-0 rounded-full px-4 py-1.5 text-sm ${c === selectedCategory ? 'bg-cyan-300 font-semibold text-slate-950' : 'bg-slate-900 text-slate-300'}`}>{c}</button>
        ))}
      </div>

      {visible.length === 0 && <p className="py-10 text-center text-slate-400">No one is live in this category. Try another one.</p>}

      <ul className="flex flex-col gap-4">
        {visible.map(s => {
          const creator = creatorProfiles.find(p => p.id === s.creatorId)!;
          return (
            <li key={s.id} className="overflow-hidden rounded-3xl bg-slate-900 shadow-[0_0_28px_-8px_rgba(232,121,249,0.55)]">
              <button onClick={() => setWatching(s)} aria-label={`Watch ${s.title}`}
                className="relative flex aspect-video w-full items-center justify-center bg-gradient-to-br from-slate-800 via-slate-900 to-fuchsia-950">
                <span className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-fuchsia-400 px-2.5 py-1 text-xs font-bold text-slate-950">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-slate-950" />Live
                </span>
                <span className="absolute right-3 top-3 rounded-full bg-black/50 px-2.5 py-1 text-xs">{compact(s.viewerCount)} watching</span>
                <span className="text-4xl opacity-60">▶</span>
              </button>
              <div className="flex items-center gap-3 p-3.5">
                <span className="flex-1">
                  <span className="block font-semibold">{s.title}</span>
                  <span className="text-sm text-slate-400">{creator.username} ✓ · {s.category}</span>
                </span>
                <button onClick={() => setTipFor(creator)} className="rounded-full border border-fuchsia-400 px-4 py-1.5 text-sm font-medium text-fuchsia-300">Tip</button>
                <button aria-label={`More options for ${creator.username}'s stream`} className="px-1 text-slate-400"
                  onClick={() => openSafety({ userId: s.creatorId, username: creator.username, type: 'stream', id: s.id })}>⋯</button>
              </div>
            </li>
          );
        })}
      </ul>

      {watching && <ViewerPlayer stream={watching} onClose={() => setWatching(null)} />}
      {tipFor && <TipSheet creator={tipFor} onClose={() => setTipFor(null)} onTip={a => onTipCreator(tipFor.id, a)} />}
    </div>
  );
};
