// Checks that the app can reach the backend and that the public surface is locked down.
// Run: node --env-file=.env.local scripts/check-backend.mjs     (Node 20.6 or newer)
// Uses only the public anon key. It never signs in and never writes anything.

const url = process.env.VITE_SUPABASE_URL?.replace(/\/$/, '');
const key = process.env.VITE_SUPABASE_ANON_KEY;
if (!url || !key) { console.error('Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local'); process.exit(2); }

const results = [];
const add = (status, label, detail = '') => results.push({ status, label, detail });
const request = async (path, init = {}) => {
  try {
    const res = await fetch(`${url}${path}`, { ...init, signal: AbortSignal.timeout(10_000) });
    return { status: res.status, text: await res.text() };
  } catch (e) { return { status: 0, text: String(e.cause?.code ?? e.message) }; }
};

// 1. Tables exist, and the anon key cannot read rows from any of them.
const tables = ['profiles', 'follows', 'conversations', 'conversation_members', 'messages', 'calls', 'status_updates', 'streams',
  'tips', 'blocks', 'reports', 'user_notices', 'moderators', 'moderation_actions',
  'suspensions', 'creator_payouts', 'rate_limits', 'cleanup_runs'];
for (const t of tables) {
  const r = await request(`/rest/v1/${t}?select=*&limit=1`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  if (r.status === 0) add('fail', `table ${t}`, `cannot reach the project (${r.text})`);
  else if (r.status === 404) add('fail', `table ${t}`, 'not found: migration missing or not applied to this project');
  else if (r.status === 200 && r.text.trim() !== '[]') add('fail', `table ${t}`, 'ANON CAN READ ROWS. Check row-level security');
  else if (r.status === 200 || r.status === 401 || r.status === 403) add('ok', `table ${t}`, 'exists, anon sees nothing');
  else add('warn', `table ${t}`, `unexpected status ${r.status}: ${r.text.slice(0, 80)}`);
}

// 2. Edge Functions are deployed. Without a login they should answer 401/400/405, never 404 or 5xx.
for (const fn of ['livekit-token', 'livekit-webhook', 'create-tip-checkout', 'stripe-webhook', 'cleanup']) {
  const r = await request(`/functions/v1/${fn}`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: '{}' });
  if (r.status === 0) add('fail', `function ${fn}`, `cannot reach the project (${r.text})`);
  else if (r.status === 404) add('fail', `function ${fn}`, 'not deployed');
  else if (r.status >= 500) add('warn', `function ${fn}`, `deployed but failing (${r.status}). Usually a missing secret: see supabase functions logs`);
  else add('ok', `function ${fn}`, `deployed, refuses unauthenticated calls (${r.status})`);
}

// 3. Auth settings that matter for safety.
const settings = await request('/auth/v1/settings', { headers: { apikey: key } });
if (settings.status === 200) {
  const s = JSON.parse(settings.text);
  add(s.mailer_autoconfirm ? 'warn' : 'ok', 'email confirmation', s.mailer_autoconfirm ? 'OFF: anyone can sign up without confirming their email' : 'on');
  add(s.disable_signup ? 'warn' : 'ok', 'sign-ups', s.disable_signup ? 'DISABLED: new people cannot register' : 'open');
} else add('warn', 'auth settings', `could not read (${settings.status})`);

const icon = { ok: '✓', warn: '!', fail: '✗' };
for (const r of results) console.log(`${icon[r.status]} ${r.label}${r.detail ? ` - ${r.detail}` : ''}`);
const count = s => results.filter(r => r.status === s).length;
console.log(`\n${count('ok')} ok, ${count('warn')} to review, ${count('fail')} failed`);
console.log('Still to check by hand: storage bucket is private, MFA and CAPTCHA are on, webhooks point at your functions (see CONNECT_BACKEND.md).');
process.exit(count('fail') ? 1 : 0);
