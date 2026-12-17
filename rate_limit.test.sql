begin;
select plan(3);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'alice@test.dev'),
  ('00000000-0000-0000-0000-00000000000b', 'bob@test.dev');
insert into conversations (id) values ('11111111-1111-1111-1111-111111111111');
insert into conversation_members values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-00000000000a'),
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-00000000000b');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

select lives_ok(
  $$insert into messages (conversation_id, sender_id, body)
    select '11111111-1111-1111-1111-111111111111', auth.uid(), 'm' || g from generate_series(1, 30) g$$,
  'the first 30 messages in a minute are allowed');
select throws_ok(
  $$insert into messages (conversation_id, sender_id, body) values ('11111111-1111-1111-1111-111111111111', auth.uid(), 'one too many')$$,
  'RL001', null, 'the 31st message is rate limited');
select throws_ok($$select public.hit_rate_limit(auth.uid(), 'x', 1, 60)$$, '42501', null, 'clients cannot call the limiter directly');

select * from finish();
rollback;
