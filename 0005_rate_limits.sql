-- Rate limiting. One fixed-window counter table, used by database triggers and by Edge Functions.
create table public.rate_limits (
  user_id      uuid not null,
  bucket       text not null,
  window_start timestamptz not null,
  hits         integer not null default 1,
  primary key (user_id, bucket, window_start)
);
alter table public.rate_limits enable row level security;   -- no policies: server-only
revoke all on public.rate_limits from anon, authenticated;

-- Counts one action. Returns false once the user is over the limit for the current window.
create function public.hit_rate_limit(p_user uuid, p_bucket text, p_max integer, p_window_seconds integer)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  n integer;
begin
  insert into rate_limits as r (user_id, bucket, window_start) values (p_user, p_bucket, w)
  on conflict (user_id, bucket, window_start) do update set hits = r.hits + 1
  returning r.hits into n;
  return n <= p_max;
end $$;
-- Clients must not call the limiter directly; triggers and Edge Functions (service role) do.
revoke execute on function public.hit_rate_limit(uuid, text, integer, integer) from public, anon, authenticated;
grant  execute on function public.hit_rate_limit(uuid, text, integer, integer) to service_role;

-- Generic insert limiter. Trigger arguments: bucket, max hits, window seconds, name of the user column.
-- Over the limit it raises SQLSTATE RL001, which the app turns into a friendly message.
create function public.limit_inserts() returns trigger
language plpgsql security definer set search_path = public as $$
declare uid uuid := (to_jsonb(new) ->> tg_argv[3])::uuid;
begin
  if uid is not null and not public.hit_rate_limit(uid, tg_argv[0], tg_argv[1]::integer, tg_argv[2]::integer) then
    raise exception 'Slow down. Try again in a little while.' using errcode = 'RL001';
  end if;
  return new;
end $$;

create trigger limit_messages before insert on public.messages
  for each row execute function public.limit_inserts('msg', '30', '60', 'sender_id');        -- 30 per minute
create trigger limit_status   before insert on public.status_updates
  for each row execute function public.limit_inserts('status', '10', '3600', 'user_id');      -- 10 per hour
create trigger limit_reports  before insert on public.reports
  for each row execute function public.limit_inserts('report', '10', '3600', 'reporter_id');  -- 10 per hour
create trigger limit_follows  before insert on public.follows
  for each row execute function public.limit_inserts('follow', '100', '3600', 'follower_id'); -- 100 per hour
create trigger limit_blocks   before insert on public.blocks
  for each row execute function public.limit_inserts('block', '50', '3600', 'blocker_id');    -- 50 per hour
create trigger limit_streams  before insert on public.streams
  for each row execute function public.limit_inserts('stream', '5', '3600', 'creator_id');    -- 5 per hour

-- New chats: 20 per hour per person (sending messages is limited separately above).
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
    if not public.hit_rate_limit(auth.uid(), 'chat', 20, 3600) then
      raise exception 'Slow down. Try again in a little while.' using errcode = 'RL001';
    end if;
    insert into conversations default values returning id into cid;
    insert into conversation_members values (cid, auth.uid()), (cid, other);
  end if;
  return cid;
end $$;

-- Housekeeping: old counters are useless. Schedule with pg_cron, for example:
--   select cron.schedule('purge-rate-limits', '17 3 * * *', 'select public.purge_rate_limits()');
create function public.purge_rate_limits() returns void language sql security definer set search_path = public as $$
  delete from rate_limits where window_start < now() - interval '1 day';
$$;
revoke execute on function public.purge_rate_limits() from public, anon, authenticated;
grant  execute on function public.purge_rate_limits() to service_role;
