# Connecting VibeStream to your Supabase project

Everything the app needs is in the repo. This is the order to do it in. Nothing here has been run against your project, so the checks in steps 1 and 7 matter.

> **Never run `supabase test db --linked` against production.** The tests create fake users. Run them on the local stack (`supabase start`, then `supabase test db`) or on a staging project.

## 0. Collect these
- Project ref and the anon key: Dashboard > Project Settings > General and API. The anon key is public. The `service_role` key is not, and no file in this repo asks for it.
- LiveKit URL, API key and secret. Stripe secret key. Cloudflare Turnstile site key and secret.
- Your app URL (and the admin app URL).

## 1. Confirm the database really has all eight migrations
1. `supabase link --project-ref <ref>` then `supabase migration list`. Local and Remote should match for 0001 to 0008.
2. Paste `scripts/verify-schema.sql` into the SQL Editor. Every row must say PASS.
   - If **old draft** rows fail, an earlier moderation draft's `0006` was applied instead of this one. The new `0006` will be skipped because its version number is already taken. Fix on a staging copy first: drop the old draft's objects, then repair the history with `supabase migration repair --status reverted 0006` and push again.
3. `supabase/config.toml` in this repo is **partial** (no `project_id`, `[api]` or `[db]`). Merge its sections into your own file. Do not overwrite yours.

## 2. App settings
- Copy `.env.example` to `.env.local` and fill in the three `VITE_` values. Do the same in `admin/` with `admin/.env.example`.
- On your host, set the same variables for production builds. A production build without them now stops with an error instead of showing demo data.
- Add to your `package.json` scripts:
  `"check:backend": "node --env-file=.env.local scripts/check-backend.mjs"`
  `"types": "supabase gen types typescript --linked > src/lib/database.types.ts"`

## 3. Edge Function secrets and deploy
1. `cp supabase/functions/.env.example supabase/functions/.env`, fill it in (it is gitignored). Generate the cleanup secret with `openssl rand -hex 32`.
2. `PROJECT_REF=<ref> ./scripts/deploy-backend.sh` links, uploads the secrets, deploys `livekit-token`, `livekit-webhook`, `create-tip-checkout`, `stripe-webhook` and `cleanup`, then runs the checks.

## 4. Dashboard settings (these cannot be set by migrations)
- **Authentication > URL Configuration:** Site URL = your app URL. Redirect URLs = app and admin app URLs.
- **Authentication > Providers > Email:** Confirm email ON. Minimum password length 10 with upper, lower and digits.
- **Authentication > Attack Protection:** CAPTCHA ON, provider Turnstile, paste the secret.
- **Authentication > Multi-Factor:** TOTP enabled (the admin app needs it).
- **Authentication > SMTP Settings:** your own email provider. The built-in sender is rate-limited and not for real users.
- **Storage:** bucket `status-media` shows as private.
- **Database > Extensions:** enable `pg_cron`, `pg_net`, `supabase_vault`.
- **Database > Backups:** daily backups on. Point-in-time recovery if your plan has it.

## 5. Webhooks
- **LiveKit** (Settings > Webhooks): `https://<ref>.supabase.co/functions/v1/livekit-webhook`
- **Stripe** (Developers > Webhooks): `https://<ref>.supabase.co/functions/v1/stripe-webhook`, events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`. Copy its signing secret into `STRIPE_WEBHOOK_SECRET` and run the deploy script again.

## 6. Schedule the cleanup job
Edit and run `scripts/schedule-cleanup.sql` once. Then do a dry run (deletes nothing):
`curl -X POST https://<ref>.supabase.co/functions/v1/cleanup -H "Authorization: Bearer <CLEANUP_SECRET>" -d '{"dryRun":true}'`

## 7. First people (SQL Editor)
```sql
-- first admin (they sign up in the main app first, then set up an authenticator app in the admin app)
insert into moderators (user_id, role) select id, 'admin' from profiles where username = 'their_username';
-- verify a creator
update profiles set is_verified = 'verified' where username = 'creator_username';
-- let that creator receive tips (after creating their Stripe connected account)
insert into creator_payouts (creator_id, stripe_account_id, charges_enabled)
select id, 'acct_...', true from profiles where username = 'creator_username';
```
Then run `npm run check:backend` once more. Expect no ✗.

## When something fails
| Symptom | Likely cause |
|---|---|
| Check says a function "deployed but failing (500)" | A secret is missing. `supabase functions logs <name>`, compare with `supabase/functions/.env.example` |
| Sign-in works but every screen is empty | Not signed in, or the anon key and URL belong to different projects |
| "Missing VITE_SUPABASE_URL" on a production build | Variables are not set on your host at build time |
| Admin app says "not authorized" | Not in `moderators`, or the session has no authenticator code yet |
| Sign-up shows a CAPTCHA error | Turnstile secret not set in Supabase, or site key does not match the domain |
| Live video never starts | `LIVEKIT_URL` must start with `wss://`, and the LiveKit webhook must point at your function |
| Cleanup log is empty | Extensions off, cron not scheduled, or `CLEANUP_SECRET` differs between function and cron job |
