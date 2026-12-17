-- Stage 4: tipping with Stripe Checkout + Connect destination charges
alter table public.tips add column stripe_session_id text unique;

-- Where a creator's tips are paid out. Server-only: RLS on with no policies, so clients can never read or write it.
-- Fill it in manually (like verification) after creating the creator's Stripe connected account.
create table public.creator_payouts (
  creator_id        uuid primary key references public.profiles(id) on delete cascade,
  stripe_account_id text not null,
  charges_enabled   boolean not null default false
);
alter table public.creator_payouts enable row level security;
revoke all on public.creator_payouts from anon, authenticated;
