-- Run with: supabase test db   (requires pgTAP, included in the Supabase local stack)
begin;
select plan(9);

-- Fixtures, created as the database owner
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'alice@test.dev'),
  ('00000000-0000-0000-0000-00000000000b', 'bob@test.dev'),
  ('00000000-0000-0000-0000-00000000000c', 'carol@test.dev');
select public.start_direct_chat('00000000-0000-0000-0000-00000000000c') where false; -- keep function referenced
insert into conversations (id) values ('11111111-1111-1111-1111-111111111111');
insert into conversation_members values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-00000000000a'),
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-00000000000c');
insert into messages (conversation_id, sender_id, body)
  values ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-00000000000a', 'private');

-- Act as alice (not verified)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

select throws_ok($$update profiles set is_verified = 'verified' where id = auth.uid()$$, '42501', null, 'cannot self-verify');
select lives_ok($$update profiles set bio = 'hello' where id = auth.uid()$$, 'can edit own bio');
select throws_ok($$insert into streams (creator_id, title, category) values (auth.uid(), 't', 'Music')$$, '42501', null, 'unverified cannot create streams');
select throws_ok($$insert into status_updates (user_id, media_path) values (auth.uid(), '00000000-0000-0000-0000-00000000000b/x.jpg')$$, '42501', null, 'cannot reference another user''s media');
select throws_ok($$insert into status_updates (user_id, caption, expires_at) values (auth.uid(), 'hi', now() + interval '1 year')$$, '42501', null, 'cannot set expires_at');
select throws_ok($$insert into tips (from_user, to_creator, amount_cents) values (auth.uid(), '00000000-0000-0000-0000-00000000000b', 500)$$, '42501', null, 'clients cannot create tips');
select throws_ok($$insert into calls (caller_id, callee_id, kind) values (auth.uid(), '00000000-0000-0000-0000-00000000000b', 'voice')$$, '42501', null, 'clients cannot log calls');

-- Block enforcement
insert into blocks (blocker_id, blocked_id) values (auth.uid(), '00000000-0000-0000-0000-00000000000b');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);
select throws_ok($$select start_direct_chat('00000000-0000-0000-0000-00000000000a')$$, 'P0001', 'cannot message this user', 'blocked user cannot start a chat');

-- Bob is in no conversation, so he sees no messages
select is((select count(*) from messages), 0::bigint, 'non-members cannot read messages');

select * from finish();
rollback;
