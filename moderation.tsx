import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { HAS_BACKEND, supabase } from './supabase';
import { SafetySheet, SafetyTarget } from '../components/SafetySheet';

export type { SafetyTarget };
export interface BlockedUser { id: string; username: string }

interface Moderation {
  blocked: Set<string>;
  blockedUsers: BlockedUser[];
  unblock: (id: string) => Promise<void>;
  openSafety: (target: SafetyTarget) => void;
}

const Ctx = createContext<Moderation>({ blocked: new Set(), blockedUsers: [], unblock: async () => {}, openSafety: () => {} });
export const useModeration = () => useContext(Ctx);

/** Holds your block list and renders the report/block sheet. Blocking is also enforced on the server for messaging. */
export const ModerationProvider: React.FC<{ me: string | null; children: React.ReactNode }> = ({ me, children }) => {
  const [blockedUsers, setBlockedUsers] = useState<BlockedUser[]>([]);
  const [target, setTarget] = useState<SafetyTarget | null>(null);

  const load = useCallback(async () => {
    if (!HAS_BACKEND || !me) return;
    const { data } = await supabase.from('blocks')
      .select('blocked_id, profile:profiles!blocks_blocked_id_fkey(username)').eq('blocker_id', me);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    setBlockedUsers(((data ?? []) as any[]).map(b => ({ id: b.blocked_id, username: b.profile?.username ?? 'Unknown' })));
  }, [me]);
  useEffect(() => { load(); }, [load]);

  const block = async (t: SafetyTarget) => {
    if (!me) return;
    const { error } = await supabase.from('blocks').insert({ blocker_id: me, blocked_id: t.userId });
    if (error && error.code !== '23505') throw error;     // 23505: already blocked
    setBlockedUsers(prev => prev.some(b => b.id === t.userId) ? prev : [...prev, { id: t.userId, username: t.username }]);
    t.onBlocked?.();
  };

  const unblock = async (id: string) => {
    if (!me) return;
    const { error } = await supabase.from('blocks').delete().eq('blocker_id', me).eq('blocked_id', id);
    if (!error) setBlockedUsers(prev => prev.filter(b => b.id !== id));
  };

  const report = async (t: SafetyTarget, category: string, details: string) => {
    if (!me) throw new Error('Not signed in');
    const { error } = await supabase.from('reports').insert({
      reporter_id: me, target_user: t.userId, target_type: t.type, target_id: t.id ?? null,
      reason: details ? `${category}: ${details}` : category,
    });
    if (error) throw error;
  };

  const value: Moderation = {
    blocked: new Set(blockedUsers.map(b => b.id)),
    blockedUsers, unblock,
    openSafety: t => { if (HAS_BACKEND && me && t.userId !== me) setTarget(t); },
  };

  return (
    <Ctx.Provider value={value}>
      {children}
      {target && (
        <SafetySheet target={target} onClose={() => setTarget(null)}
          onBlock={() => block(target)} onReport={(c, d) => report(target, c, d)} />
      )}
    </Ctx.Provider>
  );
};
