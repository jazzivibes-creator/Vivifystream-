-- Launch hardening: fixes found in the security review, plus basic report/block support.

-- 1. A user could point media_path at someone else's file and gain read access through the
--    "status media read" storage policy. Paths must now sit inside the poster's own folder.
drop policy "post status" on public.status_updates;
create policy "post status" on public.status_updates for insert to authenticated
  with check (
    user_id = auth.uid()
    and (media_path is null or (media_path like auth.uid()::text || '/%' and media_path not like '%..%'))
  );
-- Clients also could set expires_at themselves (keeping a status forever). Limit insertable columns.
revoke insert on public.status_updates from authenticated;
grant  insert (user_id, media_path, caption) on public.status_updates to authenticated;

-- 2. Anyone could forge a "missed call" on anyone else. Calls are server-written until live calling ships.
drop policy "log my call" on public.calls;

-- 3. Signup kept appending a random suffix, so the username people chose was never used.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare base text := left(lower(regexp_replace(
  coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1), ''), '[^a-z0-9_.]', '', 'g')), 24);
begin
  if char_length(base) < 3 then base := 'user'; end if;
  if exists (select 1 from profiles where username = base) or base = 'user' then
    base := left(base, 17) || '_' || substr(new.id::text, 1, 6);
  end if;
  insert into profiles (id, username) values (new.id, base);
  return new;
end $$;

-- 4. Reports and blocks (needed for app-store review of user-generated content).
create table public.blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table public.blocks enable row level security;
create policy "see my blocks" on public.blocks for select to authenticated using (blocker_id = auth.uid());
create policy "block as self"  on public.blocks for insert to authenticated with check (blocker_id = auth.uid());
create policy "unblock"        on public.blocks for delete to authenticated using (blocker_id = auth.uid());

create table public.reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_user uuid references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('user', 'message', 'status', 'stream')),
  target_id   uuid,
  reason      text not null check (char_length(reason) between 3 and 500),
  status      text not null default 'open',
  created_at  timestamptz not null default now()
);
alter table public.reports enable row level security;
create policy "file a report"  on public.reports for insert to authenticated with check (reporter_id = auth.uid());
create policy "see my reports" on public.reports for select to authenticated using (reporter_id = auth.uid());
revoke insert on public.reports from authenticated;
grant  insert (reporter_id, target_user, target_type, target_id, reason) on public.reports to authenticated;

create function public.is_blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from blocks where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a));
$$;

-- Members can send only when no one else in the chat has blocked them (or been blocked by them).
create function public.can_message(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_member(cid) and not exists (
    select 1 from conversation_members m
     where m.conversation_id = cid and m.user_id <> auth.uid() and public.is_blocked_between(auth.uid(), m.user_id));
$$;

drop policy "send as self" on public.messages;
create policy "send as self" on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.can_message(conversation_id));

create or replace function public.start_direct_chat(other uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null or other = auth.uid() then raise exception 'invalid chat'; end if;
  if public.is_blocked_between(auth.uid(), other) then raise exception 'cannot message this user'; end if;
  select a.conversation_id into cid
    from conversation_members a join conversation_members b using (conversation_id)
   where a.user_id = auth.uid() and b.user_id = other
     and (select count(*) from conversation_members m where m.conversation_id = a.conversation_id) = 2
   limit 1;
  if cid is null then
    insert into conversations default values returning id into cid;
    insert into conversation_members values (cid, auth.uid()), (cid, other);
  end if;
  return cid;
end $$;
