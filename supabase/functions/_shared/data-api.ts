import { createClient } from 'npm:@supabase/supabase-js@2.120.0';

export const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
export const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
export const gatewaySecret = Deno.env.get('RYADOM_DATA_API_SECRET') ?? '';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const trustLocalProxy = Deno.env.get('RYADOM_TRUST_LOCAL_PROXY') === 'true';
export const gatewayHeader = 'x-ryadom-data-gateway';

const authClient = supabaseUrl && anonKey ? createClient(supabaseUrl, anonKey, {
  auth: { persistSession: false, autoRefreshToken: false },
}) : null;

const fingerprintKey = gatewaySecret.length >= 32
  ? crypto.subtle.importKey('raw', new TextEncoder().encode(gatewaySecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  : null;

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, accept-profile, content-profile, prefer, range, range-unit, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, PATCH, PUT, DELETE, OPTIONS',
  'Access-Control-Expose-Headers': 'Content-Range, Range-Unit, Preference-Applied, Retry-After',
  'Cache-Control': 'no-store',
};

export function apiError(status: number, code: string, message: string, retryAfter?: number): Response {
  const headers = new Headers(corsHeaders);
  if (retryAfter) headers.set('Retry-After', String(retryAfter));
  return Response.json({ code, message, details: retryAfter ? 'retry_after=' + retryAfter : null, hint: null }, { status, headers });
}

interface Identity {
  userId: string | null;
  bearer: string;
  invalid: boolean;
}

export async function requestIdentity(req: Request): Promise<Identity> {
  const guest = { userId: null, bearer: anonKey, invalid: false };
  const authorization = req.headers.get('authorization');
  const token = authorization?.match(/^Bearer (\S+)$/i)?.[1];
  if (!authorization || token === anonKey || token?.startsWith('sb_publishable_')) return guest;
  if (!authClient || !token || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return { ...guest, invalid: true };
  const { data, error } = await authClient.auth.getClaims(token);
  if (error?.status && error.status >= 500) throw error;
  if (data?.claims.role === 'anon') return guest;
  if (!data?.claims.sub || data.claims.role !== 'authenticated') return { ...guest, invalid: true };
  return { userId: data.claims.sub, bearer: token, invalid: false };
}

async function guestFingerprint(req: Request): Promise<string> {
  if (!fingerprintKey) throw new Error('Rate limit is not configured');
  const forwarded = trustLocalProxy
    ? req.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()
    : req.headers.get('cf-connecting-ip')?.trim();
  const ip = forwarded && /^[\da-f:.]{1,45}$/i.test(forwarded) ? forwarded.toLowerCase() : 'unknown';
  const signature = await crypto.subtle.sign('HMAC', await fingerprintKey, new TextEncoder().encode(ip));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function enforceRequestLimit(req: Request, userId: string | null): Promise<Response | null> {
  if (!serviceKey || gatewaySecret.length < 32) throw new Error('Rate limit is not configured');

  const result = await fetch(supabaseUrl + '/rest/v1/rpc/consume_api_quota', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + serviceKey, apikey: serviceKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_user_id: userId, p_guest_fingerprint: userId ? null : await guestFingerprint(req) }),
    signal: AbortSignal.timeout(5000),
  });
  if (!result.ok) throw new Error('Rate limit backend unavailable');
  const retry = await result.json();
  if (!Number.isInteger(retry) || retry < 0 || retry > 60) throw new Error('Invalid rate limit response');
  return retry ? apiError(429, 'PT429', 'Слишком много запросов. Повторите позже', retry) : null;
}
