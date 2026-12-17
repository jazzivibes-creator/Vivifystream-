-- Automated cleanup: expired status posts (rows and files) and old resolved reports.
-- Everything here is server-only. The "cleanup" Edge Function (scheduled hourly) calls these.

-- 1. Reports keep a summary row; only the evidence goes.
alter table public.reports add column evidence_purged_at timestamptz;
create index reports_evidence_media_idx on public.reports ((snapshot ->> 'media_path')) where evidence_purged_at is null;

-- 2. A log of every run, so you can see it is working (and alert if it stops).
create table public.cleanup_runs (
  id               uuid primary key default gen_random_uuid(),
  ran_at           timestamptz not null default now(),
  dry_run          boolean not null default false,
  statuses_deleted integer not null default 0,
  files_deleted    integer not null default 0,
  reports_stripped integer not null default 0,
  error            text
);
alter table public.cleanup_runs enable row level security;   -- no policies
revoke all on public.cleanup_runs from anon, authenticated;

-- 3. Status rows are deleted one day after they expire (the grace period lets staff still act on a fresh report).
--    Dry run only counts.
create function public.purge_expired_status(p_dry_run boolean default false) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if p_dry_run then
    select count(*) into n from status_updates where expires_at < now() - interval '1 day';
  else
    delete from status_updates where expires_at < now() - interval '1 day';
    get diagnostics n = row_count;
  end if;
  return n;
end $$;

-- 4. Resolved reports older than p_days (never fewer than 30): delete the evidence snapshot, cut the reporter's free
--    text down to the category, and keep the row (type, status, who resolved it, when, the staff resolution note).
--    Open reports are never touched. The audit log is not touched.
create function public.purge_report_evidence(p_days integer default 90, p_dry_run boolean default false) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if p_days < 30 then raise exception 'retention must be at least 30 days'; end if;
  if p_dry_run then
    select count(*) into n from reports
     where status in ('actioned', 'dismissed') and evidence_purged_at is null
       and resolved_at < now() - make_interval(days => p_days);
  else
    update reports
       set snapshot = null,
           evidence_purged_at = now(),
           reason = case when char_length(split_part(reason, ':', 1)) >= 3 then split_part(reason, ':', 1) else 'Removed' end
     where status in ('actioned', 'dismissed') and evidence_purged_at is null
       and resolved_at < now() - make_interval(days => p_days);
    get diagnostics n = row_count;
  end if;
  return n;
end $$;

-- 5. Which files in the private bucket can go. A file is kept while a status row uses it, while a report that still
--    holds its evidence points to it, and for its first two hours (an upload happens just before its status row).
--    That also catches abandoned uploads and files from content staff removed. Files must be deleted through the
--    Storage API, not with SQL, so the Edge Function does the deleting.
create function public.status_files_to_delete(p_limit integer default 100) returns table (path text)
language sql stable security definer set search_path = public as $$
  select o.name
    from storage.objects o
   where o.bucket_id = 'status-media'
     and o.created_at < now() - interval '2 hours'
     and not exists (select 1 from public.status_updates s where s.media_path = o.name)
     and not exists (select 1 from public.reports r where r.evidence_purged_at is null and r.snapshot ->> 'media_path' = o.name)
   order by o.created_at
   limit least(p_limit, 500);
$$;

revoke execute on function public.purge_expired_status(boolean), public.purge_report_evidence(integer, boolean),
  public.status_files_to_delete(integer) from public, anon, authenticated;
grant  execute on function public.purge_expired_status(boolean), public.purge_report_evidence(integer, boolean),
  public.status_files_to_delete(integer) to service_role;
