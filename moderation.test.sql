begin;
select plan(10);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'alice@test.dev'),
  ('00000000-0000-0000-0000-00000000000b', 'bob@test.dev'),
  ('00000000-0000-0000-0000-0000000000a1', 'mod@test.dev'),
  ('00000000-0000-0000-0000-0000000000a2', 'admin@test.dev');
insert into moderators values
  ('00000000-0000-0000-0000-0000000000a1', 'moderator'),
  ('00000000-0000-0000-0000-0000000000a2', 'admin');
insert into conversations (id) values ('11111111-1111-1111-1111-111111111111');
insert into conversation_members values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-00000000000a'),
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-00000000000b');
insert into reports (reporter_id, target_user, target_type, reason)
  values ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'user', 'Spam');

-- 1. Regular users cannot use staff functions
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$select * from public.mod_queue()$$, '42501', 'not authorized', 'regular users cannot open the queue');
-- 2. Reporters cannot read the evidence snapshot
select throws_ok($$select snapshot from public.reports$$, '42501', null, 'reporters cannot read snapshots');

-- 3. Staff without a second factor are refused
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$select * from public.mod_queue()$$, '42501', 'not authorized', 'staff without MFA are refused');

-- 4. Staff with MFA can read the queue
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$select * from public.mod_queue()$$, 'staff with MFA can read the queue');

-- 5. Moderators cannot suspend for more than 7 days
select throws_ok($$select public.mod_suspend('00000000-0000-0000-0000-00000000000b', 720, 'repeat abuse')$$,
  'P0001', 'only admins can suspend for more than 7 days or permanently', 'moderators are limited to 7 days');
-- 6. Staff cannot target other staff
select throws_ok($$select public.mod_warn('00000000-0000-0000-0000-0000000000a2', 'hello there')$$,
  'P0001', 'moderator accounts must be handled by an admin outside this tool', 'staff accounts are protected');
-- 7. The audit log cannot be edited
select throws_ok($$update public.moderation_actions set reason = 'x'$$, '42501', null, 'audit log is append-only');

-- 8. Admins can suspend permanently, and it takes effect
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated","aal":"aal2"}', true);
select lives_ok($$select public.mod_suspend('00000000-0000-0000-0000-00000000000b', null, 'repeat abuse')$$, 'admins can suspend permanently');
reset role;
select is(public.is_suspended('00000000-0000-0000-0000-00000000000b'), true, 'user is now suspended');

-- 10. Suspended users cannot post
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$insert into messages (conversation_id, sender_id, body) values ('11111111-1111-1111-1111-111111111111', auth.uid(), 'hi')$$,
  'SU001', null, 'suspended users cannot send messages');

select * from finish();
rollback;
