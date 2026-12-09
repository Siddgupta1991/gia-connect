// Source of the `api` Edge Function. `npm run build:functions` bundles it, with the shared
// domain rules from src/, into supabase/functions/api/index.js for deployment.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { ApiError, runAction } from '../../../src/data/supabase/apiCore';
import type { ApiAction } from '../../../src/data/supabase/rows';
import { sendPush, serverStore } from '../../../src/data/supabase/serverStore';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const env = (k: string) => Deno.env.get(k) ?? '';
// Media goes to Cloudflare R2 once all four R2 secrets are set on the function; until then, Supabase Storage.
const r2 =
  env('R2_ACCOUNT_ID') && env('R2_ACCESS_KEY_ID') && env('R2_SECRET_ACCESS_KEY') && env('R2_BUCKET')
    ? { accountId: env('R2_ACCOUNT_ID'), accessKeyId: env('R2_ACCESS_KEY_ID'), secretAccessKey: env('R2_SECRET_ACCESS_KEY'), bucket: env('R2_BUCKET') }
    : null;
const store = serverStore(admin, { r2 });
const ctx = { now: () => new Date().toISOString(), id: () => crypto.randomUUID() };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  let body: { action?: ApiAction; payload?: Record<string, unknown> };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Bad request' }, 400);
  }
  const action = body.action;
  if (!action) return json({ error: 'Missing action' }, 400);

  // Who is calling. Only register and seedDemo work without a signed in user.
  let actorId: string | null = null;
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (jwt && jwt.split('.').length === 3) {
    const { data } = await admin.auth.getUser(jwt);
    actorId = data.user?.id ?? null;
  }

  try {
    // seedDemo refuses by itself once any account exists.
    const result = await runAction(store, ctx, action, actorId, body.payload ?? {}, { seedSecretOk: true });
    const push = sendPush(admin, result.notifications);
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(push);
    else await push;
    return json({ data: result.data });
  } catch (e) {
    if (e instanceof ApiError) return json({ error: e.message, field: e.field }, e.status);
    console.error(action, e);
    return json({ error: 'Something went wrong on the server. Please try again.' }, 500);
  }
});
