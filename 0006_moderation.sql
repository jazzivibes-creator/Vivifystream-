-- Moderation: staff roles, evidence snapshots, suspensions, warnings, audit log.
-- Staff never touch tables directly. Every action goes through a SECURITY DEFINER function that checks the role.

-- 1. Staff. Add people manually (see supabase/README.md), like verification.
create table public.moderators (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  role       text not null default 'moderator' check (role in ('moderator', 'admin')),
  created_at timestamptz not null default now()
);
alter table public.moderators enable row level security;
create policy "staff see own role" on public.moderators for select to authenticated using (user_id = auth.uid());
revoke insert, update, delete on public.moderators from authenticated, anon;

-- Staff powers require a second factor: the session must be aal2 (TOTP verified).
create function public.mod_role() returns text
language sql stable security definer set search_path = public as $$
  select m.role from moderators m
   where m.user_id = auth.uid() and coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2';
$$;
create function public.is_moderator() returns boolean
language sql stable security definer set search_path = public as $$ select public.mod_role() is not null; $$;

-- 2. Reports: resolution fields and a private evidence snapshot.
alter table public.reports
  add column snapshot    jsonb,
  add column resolution  text,
  add column resolved_by uuid references public.profiles(id),
  add column resolved_at timestamptz,
  add constraint reports_status_check check (status in ('open', 'actioned', 'dismissed'));

-- Reporters can read their own reports but never the snapshot (it can hold other people's messages).
revoke select on public.reports from authenticated, anon;
grant  select (id, reporter_id, target_user, target_type, target_id, reason, status, created_at) on public.reports to authenticated;

-- On every new report, store the evidence as it is now and set the real target from the database,
-- so a changed or deleted post cannot erase it and a reporter cannot name the wrong person.
-- For messages the snapshot holds only the reported message and the five before it, and only if the reporter is in that chat.
create function public.reports_snapshot() returns trigger
language plpgsql security definer set search_path = public as $$
declare cid uuid; owner uuid; ts timestamptz;
begin
  if new.target_type = 'message' then
    select conversation_id, sender_id, created_at into cid, owner, ts from messages where id = new.target_id;
    if cid is null or not exists (select 1 from conversation_members where conversation_id = cid and user_id = new.reporter_id) then
      raise exception 'invalid report target';
    end if;
    new.target_user := owner;
    new.snapshot := (
      select jsonb_agg(jsonb_build_object('id', x.id, 'sender_id', x.sender_id, 'body', x.body,
                                          'created_at', x.created_at, 'reported', x.id = new.target_id) order by x.created_at)
        from (select * from messages where conversation_id = cid and created_at <= ts order by created_at desc limit 6) x);
  elsif new.target_type = 'status' then
    select user_id, jsonb_build_object('caption', caption, 'media_path', media_path, 'created_at', created_at)
      into owner, new.snapshot from status_updates where id = new.target_id;
    if not found then raise exception 'invalid report target'; end if;
    new.target_user := owner;
  elsif new.target_type = 'stream' then
    select creator_id, jsonb_build_object('title', title, 'category', category, 'is_live', is_live, 'started_at', started_at)
      into owner, new.snapshot from streams where id = new.target_id;
    if not found then raise exception 'invalid report target'; end if;
    new.target_user := owner;
  else
    select jsonb_build_object('username', username, 'bio', bio) into new.snapshot from profiles where id = new.target_user;
    if not found then raise exception 'invalid report target'; end if;
  end if;
  if new.target_user = new.reporter_id then raise exception 'you cannot report yourself'; end if;
  return new;
end $$;
create trigger reports_snapshot before insert on public.reports for each row execute function public.reports_snapshot();

-- 3. Notices shown to users (warnings, removals, suspensions)
create table public.user_notices (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  kind       text not null check (kind in ('warning', 'content_removed', 'suspension')),
  message    text not null,
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index on public.user_notices (user_id, read_at);
alter table public.user_notices enable row level security;
create policy "see my notices"      on public.user_notices for select to authenticated using (user_id = auth.uid());
create policy "mark my notice read" on public.user_notices for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke update on public.user_notices from authenticated;
grant  update (read_at) on public.user_notices to authenticated;

-- 4. Suspensions (server-only table) and enforcement
create table public.suspensions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  reason     text not null,
  ends_at    timestamptz,                       -- null = permanent
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  lifted_at  timestamptz,
  lifted_by  uuid references public.profiles(id)
);
alter table public.suspensions enable row level security;   -- no policies
revoke all on public.suspensions from anon, authenticated;

create function public.is_suspended(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from suspensions where user_id = p_user and lifted_at is null and (ends_at is null or ends_at > now()));
$$;
revoke execute on function public.is_suspended(uuid) from public, anon, authenticated;
grant  execute on function public.is_suspended(uuid) to service_role;

-- Sign-in is blocked through auth.users.banned_until. Existing access tokens last up to an hour,
-- so writes are also blocked here. Named "check_*" so they run before the rate-limit triggers.
create function public.block_suspended() returns trigger
language plpgsql security definer set search_path = public as $$
declare uid uuid := (to_jsonb(new) ->> tg_argv[0])::uuid;
begin
  if uid is not null and public.is_suspended(uid) then
    raise exception 'Your account is suspended.' using errcode = 'SU001';
  end if;
  return new;
end $$;
create trigger check_suspended_messages before insert on public.messages       for each row execute function public.block_suspended('sender_id');
create trigger check_suspended_status   before insert on public.status_updates for each row execute function public.block_suspended('user_id');
create trigger check_suspended_streams  before insert on public.streams        for each row execute function public.block_suspended('creator_id');
create trigger check_suspended_follows  before insert on public.follows        for each row execute function public.block_suspended('follower_id');

create or replace function public.start_direct_chat(other uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null or other = auth.uid() then raise exception 'invalid chat'; end if;
  if public.is_suspended(auth.uid()) then raise exception 'Your account is suspended.' using errcode = 'SU001'; end if;
  if public.is_blocked_between(auth.uid(), other) then raise exception 'cannot message this user'; end if;
  select a.conversation_id into cid
    from conversation_members a join conversation_members b using (conversation_id)
   where a.user_id = auth.uid() and b.user_id = other
     and (select count(*) from conversation_members m where m.conversation_id = a.conversation_id) = 2
   limit 1;
  if cid is null then
    if not public.hit_rate_limit(auth.uid(), 'chat', 20, 3600) then
      raise exception 'Slow down. Try again in a little while.' using errcode = 'RL001';
    end if;
    insert into conversations default values returning id into cid;
    insert into conversation_members values (cid, auth.uid()), (cid, other);
  end if;
  return cid;
end $$;

-- 5. Audit log: append-only, readable by staff
create table public.moderation_actions (
  id           uuid primary key default gen_random_uuid(),
  moderator_id uuid not null references public.profiles(id),
  report_id    uuid references public.reports(id) on delete set null,
  target_user  uuid references public.profiles(id) on delete set null,
  action       text not null check (action in ('dismiss', 'warn', 'suspend', 'unsuspend', 'remove_content')),
  reason       text,
  details      jsonb,
  created_at   timestamptz not null default now()
);
create index on public.moderation_actions (target_user, created_at desc);
alter table public.moderation_actions enable row level security;
create policy "staff read audit log" on public.moderation_actions for select to authenticated using (public.is_moderator());
revoke insert, update, delete on public.moderation_actions from authenticated, anon;

-- Staff can open private status media while reviewing evidence.
create policy "staff read status media" on storage.objects for select to authenticated
  using (bucket_id = 'status-media' and public.is_moderator());

-- 6. Staff functions
create function public.mod_check_target(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_user is null then raise exception 'no target user'; end if;
  if p_user = auth.uid() then raise exception 'you cannot act on your own account'; end if;
  if exists (select 1 from moderators where user_id = p_user) then
    raise exception 'moderator accounts must be handled by an admin outside this tool';
  end if;
end $$;

create function public.mod_finish_report(p_report uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_report is null then return; end if;
  update reports set status = 'actioned', resolution = left(p_note, 500), resolved_by = auth.uid(), resolved_at = now()
   where id = p_report and status = 'open';
end $$;

create function public.mod_queue(p_status text default 'open', p_limit integer default 50, p_offset integer default 0)
returns table (id uuid, created_at timestamptz, status text, target_type text, target_id uuid, target_user uuid,
               target_username text, reporter_username text, reason text, target_report_count bigint, target_suspended boolean)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if public.mod_role() is null then raise exception 'not authorized' using errcode = '42501'; end if;
  return query
    select r.id, r.created_at, r.status, r.target_type, r.target_id, r.target_user, tp.username, rp.username, r.reason,
           (select count(*) from reports x where x.target_user = r.target_user),
           public.is_suspended(r.target_user)
      from reports r
      left join profiles tp on tp.id = r.target_user
      join profiles rp on rp.id = r.reporter_id
     where p_status = 'all' or r.status = p_status
     order by r.created_at asc
     limit least(p_limit, 100) offset greatest(p_offset, 0);
end $$;

create function public.mod_report_detail(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r reports%rowtype;
begin
  if public.mod_role() is null then raise exception 'not authorized' using errcode = '42501'; end if;
  select * into r from reports where id = p_id;
  if not found then raise exception 'report not found'; end if;
  return jsonb_build_object(
    'report', to_jsonb(r),
    'reporter', (select jsonb_build_object('id', p.id, 'username', p.username) from profiles p where p.id = r.reporter_id),
    'target', (select jsonb_build_object('id', p.id, 'username', p.username, 'bio', p.bio, 'created_at', p.created_at, 'is_verified', p.is_verified)
                 from profiles p where p.id = r.target_user),
    'suspended', public.is_suspended(r.target_user),
    'other_reports', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'type', x.target_type, 'reason', x.reason, 'status', x.status, 'created_at', x.created_at)
                                                order by x.created_at desc), '[]'::jsonb)
                        from (select * from reports where target_user = r.target_user and id <> r.id order by created_at desc limit 10) x),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('action', a.action, 'reason', a.reason, 'created_at', a.created_at,
                                                            'moderator', (select username from profiles where id = a.moderator_id))
                                          order by a.created_at desc), '[]'::jsonb)
                  from (select * from moderation_actions where target_user = r.target_user order by created_at desc limit 20) a));
end $$;

create function public.mod_dismiss(p_report uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare r reports%rowtype;
begin
  if public.mod_role() is null then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_note is null or char_length(trim(p_note)) < 3 then raise exception 'a note is required'; end if;
  select * into r from reports where id = p_report for update;
  if not found then raise exception 'report not found'; end if;
  if r.status <> 'open' then raise exception 'this report was already handled'; end if;
  update reports set status = 'dismissed', resolution = left(p_note, 500), resolved_by = auth.uid(), resolved_at = now() where id = p_report;
  insert into moderation_actions (moderator_id, report_id, target_user, action, reason)
  values (auth.uid(), p_report, r.target_user, 'dismiss', left(p_note, 500));
end $$;

create function public.mod_warn(p_user uuid, p_message text, p_report uuid default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.mod_role() is null then raise exception 'not authorized' using errcode = '42501'; end if;
  perform public.mod_check_target(p_user);
  if p_message is null or char_length(trim(p_message)) < 3 then raise exception 'a warning message is required'; end if;
  insert into user_notices (user_id, kind, message) values (p_user, 'warning', left(p_message, 500));
  insert into moderation_actions (moderator_id, report_id, target_user, action, reason)
  values (auth.uid(), p_report, p_user, 'warn', left(p_message, 500));
  perform public.mod_finish_report(p_report, 'Warning sent: ' || p_message);
end $$;

-- Moderators: up to 7 days. Admins: any length, including permanent (p_hours null).
create function public.mod_suspend(p_user uuid, p_hours integer, p_reason text, p_report uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare ends timestamptz;
begin
  if public.mod_role() is null then raise exception 'not authorized' using errcode = '42501'; end if;
  perform public.mod_check_target(p_user);
  if p_reason is null or char_length(trim(p_reason)) < 3 then raise exception 'a reason is required'; end if;
  if p_hours is not null and p_hours < 1 then raise exception 'invalid duration'; end if;
  if (p_hours is null or p_hours > 168) and public.mod_role() <> 'admin' then
    raise exception 'only admins can suspend for more than 7 days or permanently';
  end if;
  ends := case when p_hours is null then null else now() + make_interval(hours => p_hours) end;

  update suspensions set lifted_at = now(), lifted_by = auth.uid() where user_id = p_user and lifted_at is null;
  insert into suspensions (user_id, reason, ends_at, created_by) values (p_user, left(p_reason, 500), ends, auth.uid());
  update auth.users set banned_until = coalesce(ends, now() + interval '100 years') where id = p_user;
  delete from auth.sessions where user_id = p_user;                      -- sign them out everywhere
  update streams set is_live = false, ended_at = now() where creator_id = p_user and is_live;

  insert into user_notices (user_id, kind, message)
  values (p_user, 'suspension', 'Your account was suspended for breaking the community rules.');
  insert into moderation_actions (moderator_id, report_id, target_user, action, reason, details)
  values (auth.uid(), p_report, p_user, 'suspend', left(p_reason, 500), jsonb_build_object('hours', p_hours, 'ends_at', ends));
  perform public.mod_finish_report(p_report, 'Suspended: ' || p_reason);
end $$;

create function public.mod_unsuspend(p_user uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.mod_role() is distinct from 'admin' then raise exception 'only admins can lift a suspension'; end if;
  if p_reason is null or char_length(trim(p_reason)) < 3 then raise exception 'a reason is required'; end if;
  update suspensions set lifted_at = now(), lifted_by = auth.uid() where user_id = p_user and lifted_at is null;
  update auth.users set banned_until = null where id = p_user;
  insert into moderation_actions (moderator_id, target_user, action, reason)
  values (auth.uid(), p_user, 'unsuspend', left(p_reason, 500));
end $$;

-- Removes the reported item. The original stays in the report snapshot as evidence.
create function public.mod_remove_content(p_report uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare r reports%rowtype;
begin
  if public.mod_role() is null then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_note is null or char_length(trim(p_note)) < 3 then raise exception 'a note is required'; end if;
  select * into r from reports where id = p_report for update;
  if not found then raise exception 'report not found'; end if;
  perform public.mod_check_target(r.target_user);

  if r.target_type = 'status' then
    delete from status_updates where id = r.target_id;
  elsif r.target_type = 'stream' then
    update streams set is_live = false, ended_at = coalesce(ended_at, now()), title = '[removed by moderators]' where id = r.target_id;
  elsif r.target_type = 'message' then
    update messages set body = '[removed by moderators]' where id = r.target_id;
  else
    raise exception 'there is no content to remove on a user report';
  end if;

  insert into user_notices (user_id, kind, message)
  values (r.target_user, 'content_removed', 'One of your posts was removed for breaking the community rules.');
  insert into moderation_actions (moderator_id, report_id, target_user, action, reason, details)
  values (auth.uid(), p_report, r.target_user, 'remove_content', left(p_note, 500),
          jsonb_build_object('type', r.target_type, 'target_id', r.target_id));
  perform public.mod_finish_report(p_report, 'Content removed: ' || p_note);
end $$;

-- Execute rights: staff functions are callable by signed-in users but check the role inside; helpers and triggers are not callable at all.
revoke execute on function public.mod_role(), public.is_moderator(),
  public.mod_queue(text, integer, integer), public.mod_report_detail(uuid), public.mod_dismiss(uuid, text),
  public.mod_warn(uuid, text, uuid), public.mod_suspend(uuid, integer, text, uuid), public.mod_unsuspend(uuid, text),
  public.mod_remove_content(uuid, text) from public, anon;
revoke execute on function public.mod_check_target(uuid), public.mod_finish_report(uuid, text),
  public.block_suspended(), public.reports_snapshot() from public, anon, authenticated;
