-- VibeStream Stage 2: schema
create type verification_status as enum ('standard', 'verified');
create type call_kind   as enum ('voice', 'video');
create type call_result as enum ('completed', 'missed', 'declined');
create type tip_status  as enum ('pending', 'paid', 'failed');

-- Profiles (one per auth user)
create table public.profiles (
  id             uuid primary key references auth.users(id) on delete cascade,
  username       text not null unique check (username ~ '^[a-z0-9_.]{3,24}$'),
  bio            text check (char_length(bio) <= 160),
  is_verified    verification_status not null default 'standard',
  follower_count integer not null default 0,
  created_at     timestamptz not null default now()
);

create table public.follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  creator_id  uuid not null references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (follower_id, creator_id),
  check (follower_id <> creator_id)
);

-- Chats
create table public.conversations (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);
create table public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  primary key (conversation_id, user_id)
);
create index on public.conversation_members (user_id);

create table public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id       uuid not null references public.profiles(id) on delete cascade,
  body            text not null check (char_length(body) between 1 and 4000),
  created_at      timestamptz not null default now()
);
create index on public.messages (conversation_id, created_at);

-- Calls
create table public.calls (
  id         uuid primary key default gen_random_uuid(),
  caller_id  uuid not null references public.profiles(id) on delete cascade,
  callee_id  uuid not null references public.profiles(id) on delete cascade,
  kind       call_kind not null,
  result     call_result not null default 'missed',
  started_at timestamptz not null default now(),
  ended_at   timestamptz,
  check (caller_id <> callee_id)
);
create index on public.calls (caller_id, started_at desc);
create index on public.calls (callee_id, started_at desc);

-- Status (expires after 24h)
create table public.status_updates (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  media_path text,                       -- path in the status-media bucket
  caption    text check (char_length(caption) <= 200),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours'
);
create index on public.status_updates (expires_at);

-- Public TV
create table public.streams (
  id           uuid primary key default gen_random_uuid(),
  creator_id   uuid not null references public.profiles(id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 80),
  category     text not null,
  livekit_room text not null unique default gen_random_uuid()::text,
  is_live      boolean not null default false,
  viewer_count integer not null default 0,   -- updated server-side from LiveKit webhooks
  started_at   timestamptz,
  ended_at     timestamptz
);
create index on public.streams (is_live, category);

create table public.tips (
  id           uuid primary key default gen_random_uuid(),
  from_user    uuid not null references public.profiles(id),
  to_creator   uuid not null references public.profiles(id),
  stream_id    uuid references public.streams(id) on delete set null,
  amount_cents integer not null check (amount_cents between 100 and 50000),
  status       tip_status not null default 'pending',
  created_at   timestamptz not null default now(),
  check (from_user <> to_creator)
);

-- Keep follower_count in sync
create function public.sync_follower_count() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update profiles set follower_count = follower_count + 1 where id = new.creator_id;
  else
    update profiles set follower_count = greatest(follower_count - 1, 0) where id = old.creator_id;
  end if;
  return null;
end $$;
create trigger follows_count after insert or delete on public.follows
  for each row execute function public.sync_follower_count();

-- Create a profile whenever someone signs up
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare base text := lower(regexp_replace(coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1), 'user'), '[^a-z0-9_.]', '', 'g'));
begin
  if char_length(base) < 3 then base := 'user' || substr(new.id::text, 1, 6); end if;
  insert into profiles (id, username)
  values (new.id, left(base, 17) || '_' || substr(new.id::text, 1, 6));  -- user can change it later
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Start (or reuse) a direct chat with another user
create function public.start_direct_chat(other uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null or other = auth.uid() then raise exception 'invalid chat'; end if;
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

-- Realtime
alter publication supabase_realtime add table public.messages, public.streams, public.status_updates;
