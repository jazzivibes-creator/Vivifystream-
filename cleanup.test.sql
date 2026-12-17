begin;
select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'alice@test.dev'),
  ('00000000-0000-0000-0000-00000000000b', 'bob@test.dev');

-- One status expired two days ago, one still active
insert into status_updates (id, user_id, media_path, caption, expires_at) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000000a', 'a/expired.jpg', 'old', now() - interval '2 days'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-00000000000a', 'a/active.jpg',  'new', now() + interval '1 hour');

-- r1: resolved 100 days ago (evidence should go). r2: resolved 10 days ago (keep). r3: still open.
insert into reports (id, reporter_id, target_type, target_id, reason) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000000b', 'status', '00000000-0000-0000-0000-0000000000e1', 'Spam: lots of private detail');
insert into reports (id, reporter_id, target_user, target_type, reason) values
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000a', 'user', 'Harassment or bullying: details'),
  ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000a', 'user', 'Something else');
update reports set status = 'actioned',  resolved_at = now() - interval '100 days', resolution = 'removed'  where id = '00000000-0000-0000-0000-0000000000f1';
update reports set status = 'dismissed', resolved_at = now() - interval '10 days',  resolution = 'no issue'
  , snapshot = jsonb_build_object('media_path', 'a/evidence.jpg')                                            where id = '00000000-0000-0000-0000-0000000000f2';

insert into storage.objects (bucket_id, name, created_at) values
  ('status-media', 'a/orphan.jpg',   now() - interval '3 days'),   -- nothing uses it: delete
  ('status-media', 'a/expired.jpg',  now() - interval '3 days'),   -- only a purged report used it: delete
  ('status-media', 'a/active.jpg',   now() - interval '3 days'),   -- active status: keep
  ('status-media', 'a/evidence.jpg', now() - interval '3 days'),   -- evidence still retained: keep
  ('status-media', 'a/fresh.jpg',    now());                       -- under two hours old: keep

select is(public.purge_expired_status(true), 1, 'dry run counts the expired status');
select is((select count(*) from status_updates), 2::bigint, 'dry run deletes nothing');
select is(public.purge_expired_status(false), 1, 'the expired status is deleted');
select is((select count(*) from status_updates), 1::bigint, 'the active status stays');

select is(public.purge_report_evidence(90, true), 1, 'dry run counts the old resolved report');
select ok((select snapshot is not null from reports where id = '00000000-0000-0000-0000-0000000000f1'), 'dry run strips nothing');
select is(public.purge_report_evidence(90, false), 1, 'the old resolved report is stripped');
select ok((select snapshot is null and reason = 'Spam' and evidence_purged_at is not null from reports where id = '00000000-0000-0000-0000-0000000000f1'),
  'evidence is gone, only the category is left, and the purge is recorded');
select is((select count(*) from reports), 3::bigint, 'no report rows are deleted');
select ok((select snapshot is not null and evidence_purged_at is null from reports where id = '00000000-0000-0000-0000-0000000000f2'),
  'a report resolved 10 days ago keeps its evidence');

select is((select count(*) from public.status_files_to_delete(100)), 2::bigint, 'only the orphan and the purged-evidence file can be deleted');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
select throws_ok($$select public.purge_expired_status(false)$$, '42501', null, 'signed-in users cannot run the cleanup');
select throws_ok($$select count(*) from public.cleanup_runs$$, '42501', null, 'signed-in users cannot read the run log');

select * from finish();
rollback;
