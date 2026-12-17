import { createClient } from 'npm:@supabase/supabase-js@2';
import { AccessToken } from 'npm:livekit-server-sdk@2.9.0';

const cors = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    // Act as the signed-in user so row-level security applies to every lookup below.
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return json({ error: 'Sign in to continue.' }, 401);

    // 30 token requests per minute per person
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: allowed } = await admin.rpc('hit_rate_limit', { p_user: user.id, p_bucket: 'lk-token', p_max: 30, p_window_seconds: 60 });
    if (!allowed) return json({ error: 'Too many requests. Wait a minute and try again.' }, 429);

    const { data: suspended } = await admin.rpc('is_suspended', { p_user: user.id });
    if (suspended) return json({ error: 'Your account is suspended.' }, 403);
    const { data: suspended } = await admin.rpc('is_suspended', { u: user.id });
    if (suspended) return json({ error: 'This account is suspended.' }, 403);
    const { data: suspended } = await admin.from('suspensions').select('user_id').eq('user_id', user.id).gt('until', new Date().toISOString()).maybeSingle();
    if (suspended) return json({ error: 'Your account is suspended.' }, 403);

    const { streamId, role } = await req.json();
    const { data: stream } = await supabase
      .from('streams').select('id, creator_id, livekit_room, is_live').eq('id', streamId).single();
    if (!stream) return json({ error: 'This stream does not exist.' }, 404);

    const publishing = role === 'publisher';
    if (publishing) {
      if (stream.creator_id !== user.id) return json({ error: 'Only the creator can go live on this stream.' }, 403);
      const { data: profile } = await supabase.from('profiles').select('is_verified').eq('id', user.id).single();
      if (profile?.is_verified !== 'verified') return json({ error: 'Only verified creators can go live.' }, 403);
    } else if (!stream.is_live) {
      return json({ error: 'This stream has ended.' }, 409);
    }

    const at = new AccessToken(Deno.env.get('LIVEKIT_API_KEY')!, Deno.env.get('LIVEKIT_API_SECRET')!, {
      identity: user.id,
      ttl: '2h',
    });
    at.addGrant({
      room: stream.livekit_room,
      roomJoin: true,
      canPublish: publishing,
      canPublishData: publishing,
      canSubscribe: true,
    });
    return json({ token: await at.toJwt(), url: Deno.env.get('LIVEKIT_URL') });
  } catch (e) {
    console.error(e);
    return json({ error: 'Could not start the stream session. Try again.' }, 500);
  }
});
