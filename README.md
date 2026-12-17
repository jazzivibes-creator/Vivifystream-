# VibeStream moderation dashboard

A separate web app for staff. It is not linked from the main app and should live on its own domain.

## Run it
1. `cp .env.example .env.local` and fill in the Supabase URL, anon key and Turnstile site key.
2. `npm install && npm run dev`
3. Apply `supabase/migrations/0006_moderation.sql` to your project and enable MFA (TOTP) in Supabase Auth.

## Add staff (manual, SQL editor)
Staff sign up in the main app first, then:
```sql
insert into moderators (user_id, role)
select id, 'moderator' from profiles where username = 'their_username';   -- or 'admin'
```
- **moderator**: review reports; dismiss, warn, remove content, suspend up to 7 days.
- **admin**: also suspend for 30 days or permanently, and lift suspensions.
To remove access: `delete from moderators where user_id = '...';`

## How it is protected
- Staff power lives in the database (`moderators` table plus SECURITY DEFINER functions), not in this app.
- Every function requires a session with a verified authenticator code (aal2).
- The browser holds only the anon key. Never put the service-role key here.
- Every action is written to the append-only audit log.
- Staff cannot act on their own account or on other staff.

## Hosting (before real use)
- Its own domain, for example `mod.example.com`. Do not link to it from the main app.
- Restrict access at your host: IP allowlist, VPN or SSO (Cloudflare Access works well).
- Send these headers: `Content-Security-Policy: default-src 'self'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; img-src 'self' data: blob: https://*.supabase.co; media-src https://*.supabase.co; connect-src 'self' https://*.supabase.co wss://*.supabase.co; style-src 'self' 'unsafe-inline'`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`.
- Add this domain to Supabase Auth redirect URLs.
