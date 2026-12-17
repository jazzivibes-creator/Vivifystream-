-- VibeStream Stage 2: row-level security
alter table public.profiles             enable row level security;
alter table public.follows              enable row level security;
alter table public.conversations        enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages             enable row level security;
alter table public.calls                enable row level security;
alter table public.status_updates       enable row level security;
alter table public.streams              enable row level security;
alter table public.tips                 enable row level security;

-- Helper: membership check (security definer avoids recursive policies)
create function public.is_member(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from conversation_members where conversation_id = cid and user_id = auth.uid());
$$;

-- Profiles: readable by signed-in users; users edit only username and bio of their own row
create policy "profiles readable"  on public.profiles for select to authenticated using (true);
create policy "profiles self edit" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
revoke update on public.profiles from authenticated, anon;
grant  update (username, bio) on public.profiles to authenticated;   -- is_verified and follower_count are server-only

-- Follows
create policy "follows readable"   on public.follows for select to authenticated using (true);
create policy "follow as self"     on public.follows for insert to authenticated with check (follower_id = auth.uid());
create policy "unfollow as self"   on public.follows for delete to authenticated using (follower_id = auth.uid());

-- Chats: members only. New chats are created through start_direct_chat().
create policy "see my conversations" on public.conversations        for select to authenticated using (public.is_member(id));
create policy "see co-members"       on public.conversation_members for select to authenticated using (public.is_member(conversation_id));
create policy "read chat messages"   on public.messages for select to authenticated using (public.is_member(conversation_id));
create policy "send as self"         on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.is_member(conversation_id));

-- Calls: only the two people involved
create policy "see my calls"   on public.calls for select to authenticated using (auth.uid() in (caller_id, callee_id));
create policy "log my call"    on public.calls for insert to authenticated with check (caller_id = auth.uid());

-- Status: everyone sees unexpired; owner manages their own
create policy "see active status" on public.status_updates for select to authenticated
  using (expires_at > now() or user_id = auth.uid());
create policy "post status"       on public.status_updates for insert to authenticated with check (user_id = auth.uid());
create policy "delete own status" on public.status_updates for delete to authenticated using (user_id = auth.uid());

-- Streams: anyone signed in can watch; only verified creators can create or edit their own
create policy "streams readable" on public.streams for select to authenticated using (true);
create policy "verified can create stream" on public.streams for insert to authenticated
  with check (creator_id = auth.uid()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_verified = 'verified'));
create policy "creator edits stream" on public.streams for update to authenticated
  using (creator_id = auth.uid()) with check (creator_id = auth.uid());
revoke update on public.streams from authenticated;
grant  update (title, category, is_live, started_at, ended_at) on public.streams to authenticated;  -- viewer_count and room are server-only

-- Tips: senders and receivers can read. No client insert policy: tips are created by an Edge Function after payment.
create policy "see my tips" on public.tips for select to authenticated using (auth.uid() in (from_user, to_creator));

-- Storage: status media is PRIVATE. Files are read through signed URLs; writes only into your own folder (user-id/filename).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('status-media', 'status-media', false, 10485760, array['image/jpeg','image/png','image/webp','video/mp4'])
on conflict (id) do nothing;

create policy "status media upload own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'status-media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "status media delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'status-media' and (storage.foldername(name))[1] = auth.uid()::text);

-- Signed URLs need read access: owners always, everyone else only while the status is unexpired.
create policy "status media read" on storage.objects for select to authenticated
  using (bucket_id = 'status-media' and (
    (storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from public.status_updates s where s.media_path = name and s.expires_at > now())
  ));

-- Stage 3: clients may not set viewer_count or livekit_room when creating a stream.
revoke insert on public.streams from authenticated;
grant  insert (creator_id, title, category, is_live, started_at) on public.streams to authenticated;
