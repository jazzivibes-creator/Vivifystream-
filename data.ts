import { useCallback, useEffect, useState } from 'react';
import { CallRecord, ChatPreview, Message, StatusUpdate, UserProfile } from '../types';
import { HAS_BACKEND, supabase } from './supabase';
import { getStatusMediaUrls, uploadStatusMedia } from './statusMedia';
import type { Tables } from './database.types';

/* eslint-disable @typescript-eslint/no-explicit-any */
const PROFILE_COLS = 'id, username, is_verified, follower_count, bio';

type ProfileRow = Pick<Tables<'profiles'>, 'id' | 'username' | 'is_verified' | 'follower_count' | 'bio'>;
export const toProfile = (r: ProfileRow): UserProfile => ({
  id: r.id, username: r.username, isVerified: r.is_verified, followerCount: r.follower_count, bio: r.bio ?? undefined,
});
const toMessage = (r: any, me: string | null): Message => ({
  id: r.id, fromMe: r.sender_id === me, text: r.body, timestamp: new Date(r.created_at).getTime(),
});

/** Runs `load` now and again whenever one of the tables changes. */
function useRealtimeLoad(name: string, tables: string[], load: () => void | Promise<void>, enabled: boolean) {
  useEffect(() => {
    if (!HAS_BACKEND || !enabled) return;
    load();
    let ch = supabase.channel(name);
    for (const table of tables) ch = ch.on('postgres_changes', { event: '*', schema: 'public', table }, () => load());
    ch.subscribe();
    // Reload after a dropped connection so lists never stay stale (the live channel reconnects by itself).
    const onOnline = () => { load(); };
    window.addEventListener('online', onOnline);
    return () => { window.removeEventListener('online', onOnline); supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, enabled, load]);
}

/* ---------- Chats ---------- */
export function useChats(me: string | null) {
  const [chats, setChats] = useState<ChatPreview[]>([]);
  const load = useCallback(async () => {
    if (!me) return;
    const { data: members } = await supabase.from('conversation_members')
      .select(`conversation_id, profile:profiles(${PROFILE_COLS})`).neq('user_id', me);
    const rows = (members ?? []) as any[];
    const ids = rows.map(m => m.conversation_id);
    const { data: msgs } = ids.length
      ? await supabase.from('messages').select('id, conversation_id, sender_id, body, created_at')
          .in('conversation_id', ids).order('created_at', { ascending: false }).limit(300)
      : { data: [] as any[] };
    const last = new Map<string, Message>();
    for (const m of msgs ?? []) if (!last.has(m.conversation_id)) last.set(m.conversation_id, toMessage(m, me));
    setChats(rows.map(m => ({ id: m.conversation_id, other: toProfile(m.profile), last: last.get(m.conversation_id) }))
      .sort((a, b) => (b.last?.timestamp ?? 0) - (a.last?.timestamp ?? 0)));
  }, [me]);
  useRealtimeLoad('chat-list', ['messages', 'conversation_members'], load, !!me);
  return chats;
}

export function useMessages(chatId: string | null, me: string | null) {
  const [messages, setMessages] = useState<Message[]>([]);
  useEffect(() => {
    if (!HAS_BACKEND || !chatId) return;
    setMessages([]);
    supabase.from('messages').select('id, sender_id, body, created_at')
      .eq('conversation_id', chatId).order('created_at').then(({ data }) =>
        setMessages(prev => {
          const loaded = (data ?? []).map(r => toMessage(r, me));
          return [...loaded, ...prev.filter(p => !loaded.some(l => l.id === p.id))];
        }));
    const ch = supabase.channel(`chat-${chatId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${chatId}` },
        p => setMessages(prev => prev.some(m => m.id === p.new.id) ? prev : [...prev, toMessage(p.new, me)]))
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [chatId, me]);

  const send = async (text: string) => {
    if (!chatId || !me) return;
    const { error } = await supabase.from('messages').insert({ conversation_id: chatId, sender_id: me, body: text });
    if (error) throw error;
  };
  return { messages, send };
}

export async function startChat(otherUserId: string): Promise<string> {
  const { data, error } = await supabase.rpc('start_direct_chat', { other: otherUserId });
  if (error) throw error;
  return data as string;
}

/* ---------- Calls (history only; live calls are a later step) ---------- */
export function useCalls(me: string | null) {
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const load = useCallback(async () => {
    if (!me) return;
    const { data } = await supabase.from('calls')
      .select(`id, caller_id, kind, result, started_at,
        caller:profiles!calls_caller_id_fkey(${PROFILE_COLS}), callee:profiles!calls_callee_id_fkey(${PROFILE_COLS})`)
      .order('started_at', { ascending: false }).limit(50);
    setCalls(((data ?? []) as any[]).map(c => {
      const outgoing = c.caller_id === me;
      return {
        id: c.id, kind: c.kind, timestamp: new Date(c.started_at).getTime(),
        other: toProfile(outgoing ? c.callee : c.caller),
        direction: outgoing ? 'outgoing' : c.result === 'missed' ? 'missed' : 'incoming',
      } as CallRecord;
    }));
  }, [me]);
  useRealtimeLoad('call-list', ['calls'], load, !!me);
  return calls;
}

/* ---------- Status ---------- */
export function useStatus(me: string | null) {
  const [updates, setUpdates] = useState<StatusUpdate[]>([]);
  const load = useCallback(async () => {
    const { data } = await supabase.from('status_updates')
      .select(`id, user_id, media_path, caption, created_at, author:profiles(${PROFILE_COLS})`)
      .gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(50);
    const rows = (data ?? []) as any[];
    const urls = await getStatusMediaUrls(rows.map(r => r.media_path).filter(Boolean)).catch(() => ({} as Record<string, string>));
    setUpdates(rows.map(r => ({
      id: r.id, userId: r.user_id, caption: r.caption ?? '', timestamp: new Date(r.created_at).getTime(),
      mediaUrl: r.media_path ? urls[r.media_path] ?? '' : '', author: toProfile(r.author),
    })));
  }, []);
  useRealtimeLoad('status-feed', ['status_updates'], load, !!me);

  const post = async (caption: string, file?: File) => {
    if (!me) return;
    const media_path = file ? await uploadStatusMedia(me, file) : null;
    const { error } = await supabase.from('status_updates').insert({ user_id: me, caption: caption || null, media_path });
    if (error) throw error;
  };
  return { updates, post };
}

/* ---------- Profiles + follows ---------- */
export function useProfiles(me: string | null) {
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [mine, setMine] = useState<UserProfile | null>(null);
  const [following, setFollowing] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!HAS_BACKEND || !me) return;
    (async () => {
      const [{ data: ps }, { data: fs }] = await Promise.all([
        supabase.from('profiles').select(PROFILE_COLS).order('follower_count', { ascending: false }).limit(50),
        supabase.from('follows').select('creator_id').eq('follower_id', me),
      ]);
      const all = (ps ?? []).map(toProfile);
      setMine(all.find(p => p.id === me) ?? null);
      setProfiles(all.filter(p => p.id !== me));
      setFollowing(new Set((fs ?? []).map(f => f.creator_id)));
    })();
  }, [me]);

  const toggleFollow = async (id: string) => {
    if (!me) return;
    const isFollowing = following.has(id);
    const delta = isFollowing ? -1 : 1;
    setFollowing(prev => { const n = new Set(prev); isFollowing ? n.delete(id) : n.add(id); return n; });
    setProfiles(prev => prev.map(p => p.id === id ? { ...p, followerCount: Math.max(p.followerCount + delta, 0) } : p));
    const { error } = isFollowing
      ? await supabase.from('follows').delete().eq('follower_id', me).eq('creator_id', id)
      : await supabase.from('follows').insert({ follower_id: me, creator_id: id });
    if (error) { // undo
      setFollowing(prev => { const n = new Set(prev); isFollowing ? n.add(id) : n.delete(id); return n; });
      setProfiles(prev => prev.map(p => p.id === id ? { ...p, followerCount: Math.max(p.followerCount - delta, 0) } : p));
    }
  };

  const saveMine = async (username: string, bio: string) => {
    if (!me) return;
    const { error } = await supabase.from('profiles').update({ username, bio: bio || null }).eq('id', me);
    if (error) throw new Error('Usernames use 3 to 24 lowercase letters, numbers, _ or . and must be unique.');
    setMine(m => m && { ...m, username, bio: bio || undefined });
  };
  return { profiles, mine, following, toggleFollow, saveMine };
}
