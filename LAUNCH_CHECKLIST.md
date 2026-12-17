# VibeStream launch checklist

Nothing here has been run against real projects yet. Treat every item as unverified until you tick it.

## 1. Security review

Fixed in `0004_hardening.sql` (apply it, then run the tests):
- [ ] A user could set `status_updates.media_path` to someone else's file and read it through a signed URL. Paths are now limited to the poster's own folder.
- [ ] Clients could set their own `expires_at` and keep a status forever. Insert columns are now limited.
- [ ] Anyone could insert fake "missed call" records for other users. Client call inserts are removed until live calls ship.
- [ ] Signup ignored the chosen username. Fixed.
- [ ] No way to block or report. `blocks` and `reports` tables are added, and blocked users cannot start chats or send messages.

Still open (decide before launch):
- [ ] Report and block buttons are built (chat header and messages, profiles, status, Public TV, plus an Unblock list in Profiles). Test each end to end. Required by Apple and Google for apps with user-generated content.
- [ ] Rate limiting and CAPTCHA are built (`0005_rate_limits.sql`, Edge Function limits, Turnstile on sign-in and sign-up). Create the Turnstile widget, set the keys, enable CAPTCHA in the production dashboard, run `supabase test db`, and tune the numbers during the beta.
- [ ] Moderation dashboard is built (`admin/` app and `0006_moderation.sql`): queue, saved evidence, dismiss, warn, remove content, suspend, audit log, authenticator-app sign-in for staff. Set it up: add staff, host it on its own domain behind an IP allowlist or SSO, add the security headers from `admin/README.md`, and run `supabase test db`.
- [ ] Moderation process: who is on rota, response targets (for example 24 hours for open reports, 1 hour for anything involving minors or threats), how people appeal a suspension, and a weekly read-through of the audit log. Run a practice report through every action.
- [ ] Privacy policy must say moderators can read a reported message and the five before it, that evidence is kept for 90 days after a report is resolved, and that a summary (type, category, outcome, dates) is kept after that.
- [ ] Staff accounts: at least two admins, an authenticator app on each, and access removed the day someone leaves.
- [ ] Refunds and disputes: `stripe-webhook` does not handle `charge.refunded` or `charge.dispute.created`, so refunded tips stay "paid".
- [ ] Cleanup job is built (`0007_cleanup.sql`, `cleanup` function): deploy it, set `CLEANUP_SECRET`, schedule it with the SQL in `supabase/README.md`, run a dry run first, and alert if `cleanup_runs` has no row in the last 3 hours or has an `error`. It also clears rate-limit counters.
- [ ] Storage and data abuse: upload quota per user, and file size limits at your CDN.
- [ ] Blocked users can still see each other's profiles, status and streams.
- [ ] Confirm no secret has a `VITE_` prefix and the service-role key appears only in Edge Function secrets.
- [ ] Review Supabase Dashboard > Advisors (security) and fix every warning.
- [ ] CORS on Edge Functions is `*`. Restrict to your domain.
- [ ] Privacy policy, terms of service, account deletion flow, age requirement (13+ or 16+ by region).
- [ ] Payments: confirm Stripe Connect terms for tips, tax handling, and that "creator receives the full amount" matches what you tell users.

## 2. Testing

Automated (`supabase/tests/security.test.sql`, run in CI):
- [ ] `supabase test db` passes. It covers self-verification, stream creation by unverified users, foreign media paths, forged expiry, tips, calls, blocking and message privacy.

Manual, with two real accounts (A = verified creator, B = viewer), on a phone and a desktop browser:
- [ ] Sign up B with email, confirm email, sign in, sign out, sign in again. Wrong password shows an error.
- [ ] Username chosen at signup is the one shown on the profile. Editing it to an invalid or taken name shows the error.
- [ ] A follows B and unfollows. Count changes, and survives a refresh.
- [ ] A taps Message on B's profile. Messages arrive on B's screen without refreshing, in order. A second Message tap reopens the same chat.
- [ ] A blocks B. B can no longer message A or start a new chat.
- [ ] B posts a status with a photo, then an MP4 over 10 MB (should fail with a clear message). A sees the photo, and the image URL stops working after an hour.
- [ ] B cannot see the Go live button. A can, starts a stream, B watches it, viewer count rises and falls, A ends the stream and it disappears from Public TV.
- [ ] A closes the browser tab mid-stream. The stream ends (webhook) and B's player closes.
- [ ] B tips A $5 with Stripe test card 4242 4242 4242 4242. Status becomes `paid`. Cancelling at Stripe shows "Tip cancelled" and no charge. A tip to a creator without payout setup shows a clear error.
- [ ] Load: 50 viewers on one stream, 20 people chatting. Watch LiveKit and Supabase dashboards.
- [ ] Poor network: switch to airplane mode while chatting and streaming, then back.
- [ ] Accessibility: keyboard-only through every screen, screen reader labels on buttons, text contrast.

- [ ] Moderator flows: a moderator can see the queue and evidence; a normal user cannot call the `mod_*` functions or read evidence snapshots; a moderator cannot act on another moderator or on themselves; only admins can suspend beyond 7 days or lift a suspension; a suspended person is signed out, cannot post or stream, and their live stream ends.
- [ ] Cleanup in staging: after a dry run, make an expired status and a report resolved over 90 days ago (set `resolved_at` by hand), run the job, and confirm the status row and file are gone, the report keeps its summary but not its evidence, and a recent report's evidence is untouched.
- [ ] Threats to life, child safety and illegal content need an escalation route outside this dashboard (and legal reporting duties in your country).

## 3. Deployment

- [ ] Separate Supabase projects for staging and production. Apply migrations to staging first.
- [ ] Secrets set for each environment (see `.env.example`). Stripe and LiveKit in test mode on staging.
- [ ] Production auth settings in the dashboard match `config.toml`: site URL, redirect URLs, email confirmations on, password rules, SMTP provider (the default sender is rate-limited and not for production).
- [ ] Webhooks pointed at the production function URLs (LiveKit and Stripe), signing secrets set, and test events succeed.
- [ ] Point-in-time recovery or daily backups on. Practise a restore once.
- [ ] Frontend hosting with HTTPS, security headers (CSP, `X-Content-Type-Options`, `Referrer-Policy`), and `VITE_` variables set for production.
- [ ] Error monitoring (Sentry or similar) in the app and on Edge Function logs. Alerts for failed webhooks.
- [ ] Cost limits: Supabase spend cap, LiveKit usage alerts, Stripe radar rules.
- [ ] Rollout: invite-only beta (about 50 people) for 1 to 2 weeks, then widen. Keep a kill switch: ability to disable tips and Go live from the database.
- [ ] Rollback plan: a migration is never edited after it has shipped. Add a new one instead.

## 4. Known gaps (not launch-blocking)
- Live voice and video calls, stream chat, push notifications, in-app Stripe onboarding for creators, stream scheduling.
