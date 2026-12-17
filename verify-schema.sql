-- Read-only. Paste into Dashboard > SQL Editor. Every row should say PASS. Failures are listed first.
with
objects(label, ok) as (
  select 'table ' || t, to_regclass('public.' || t) is not null
    from unnest(array['profiles','follows','conversations','conversation_members','messages','calls','status_updates','streams','tips',
                      'blocks','reports','user_notices','moderators','moderation_actions','suspensions','creator_payouts','rate_limits','cleanup_runs']) t
  union all
  select 'function ' || f, to_regprocedure(f) is not null
    from unnest(array['public.start_direct_chat(uuid)','public.hit_rate_limit(uuid,text,integer,integer)','public.is_suspended(uuid)',
                      'public.mod_queue(text,integer,integer)','public.mod_report_detail(uuid)','public.mod_dismiss(uuid,text)',
                      'public.mod_warn(uuid,text,uuid)','public.mod_suspend(uuid,integer,text,uuid)','public.mod_unsuspend(uuid,text)',
                      'public.mod_remove_content(uuid,text)','public.purge_expired_status(boolean)','public.purge_report_evidence(integer,boolean)',
                      'public.status_files_to_delete(integer)','public.purge_rate_limits()']) f
),
-- An earlier moderation draft used different names. If any of these exist, that draft's migration was applied instead of 0006.
leftovers(label, ok) as (
  select 'old draft table ' || t || ' is absent', to_regclass('public.' || t) is null from unnest(array['staff_roles','warnings','mod_actions']) t
  union all
  select 'old draft function ' || p || ' is absent',
         not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = p)
    from unnest(array['moderator_role','mod_close_reports']) p
),
rls(label, ok) as (
  select 'row-level security on ' || c.relname, c.relrowsecurity
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
),
grants(label, ok) as (
  select 'signed-in users can run ' || f, case when to_regprocedure(f) is null then false else has_function_privilege('authenticated', f, 'execute') end
    from unnest(array['public.is_moderator()','public.mod_role()','public.mod_queue(text,integer,integer)','public.mod_report_detail(uuid)',
                      'public.mod_dismiss(uuid,text)','public.mod_warn(uuid,text,uuid)','public.mod_suspend(uuid,integer,text,uuid)',
                      'public.mod_unsuspend(uuid,text)','public.mod_remove_content(uuid,text)',
                      'public.is_member(uuid)','public.can_message(uuid)','public.start_direct_chat(uuid)']) f
  union all
  select 'anon cannot run ' || f, case when to_regprocedure(f) is null then false else not has_function_privilege('anon', f, 'execute') end
    from unnest(array['public.is_moderator()','public.mod_queue(text,integer,integer)','public.mod_suspend(uuid,integer,text,uuid)']) f
),
privs(label, ok) as (
  values
  ('clients cannot read report snapshots',
     case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'reports' and column_name = 'snapshot')
          then not has_column_privilege('authenticated', 'public.reports', 'snapshot', 'select') else false end),
  ('clients cannot edit is_verified',
     case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'is_verified')
          then not has_column_privilege('authenticated', 'public.profiles', 'is_verified', 'update') else false end),
  ('clients cannot read rate_limits',
     case when to_regclass('public.rate_limits') is null then false else not has_table_privilege('authenticated', 'public.rate_limits', 'select') end),
  ('clients cannot call hit_rate_limit',
     case when to_regprocedure('public.hit_rate_limit(uuid,text,integer,integer)') is null then false
          else not has_function_privilege('authenticated', 'public.hit_rate_limit(uuid,text,integer,integer)', 'execute') end),
  ('status-media bucket is private', coalesce((select not public from storage.buckets where id = 'status-media'), false)),
  ('realtime publishes messages',
     exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'))
)
select case when ok then 'PASS' else 'FAIL' end as result, label
  from (select * from objects union all select * from leftovers union all select * from rls union all select * from grants union all select * from privs) x
 order by ok, label;
