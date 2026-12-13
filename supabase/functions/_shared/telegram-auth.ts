import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0';

const encoder = new TextEncoder();
const AUTH_EMAIL_PATTERN = /^tg_[0-9a-f]{64}@telegram\.ryadom\.invalid$/;
const PROFILE_FIELDS = 'id, is_blocked';

export type AuthSessionPayload = { access_token: string; refresh_token: string };

export class TelegramAccountBlocked extends Error {
  constructor(readonly userId: string) {
    super('Telegram profile is blocked or unavailable');
  }
}

export function telegramAuthClients() {
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !serviceKey || !anonKey) throw new Error('Telegram auth is unavailable');
  const options = { auth: { autoRefreshToken: false, persistSession: false } };
  return { admin: createClient(url, serviceKey, options), sessionClient: createClient(url, anonKey, options) };
}

export async function widgetKey(botToken: string) {
  const secret = await crypto.subtle.digest('SHA-256', encoder.encode(botToken));
  return crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['verify', 'sign']);
}

export function telegramDisplayName(firstName: unknown, lastName: unknown): string | null {
  const names = [firstName, lastName];
  if (names.some(value => value != null && (typeof value !== 'string' || value.length > 2048 || /[\r\n\u0000]/.test(value)))) {
    return null;
  }
  return names.filter(value => typeof value === 'string').join(' ').trim() || 'Пользователь Telegram';
}

async function authEmail(telegramId: string, key: CryptoKey) {
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode('ryadom-auth:' + telegramId));
  const hex = Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, '0')).join('');
  return 'tg_' + hex + '@telegram.ryadom.invalid';
}

export async function issueTelegramSession(
  admin: SupabaseClient, sessionClient: SupabaseClient, telegramId: string, name: string, key: CryptoKey,
): Promise<{ userId: string; session: AuthSessionPayload }> {
  const existing = await admin.from('users').select(PROFILE_FIELDS).eq('telegram_id', telegramId).maybeSingle();
  if (existing.error) throw new Error('Telegram profile lookup failed');
  if (existing.data?.is_blocked) throw new TelegramAccountBlocked(existing.data.id);

  let email = await authEmail(telegramId, key);
  if (existing.data) {
    const identity = await admin.auth.admin.getUserById(existing.data.id);
    if (identity.error) throw identity.error;
    const oldEmail = identity.data.user?.email;
    if (oldEmail && AUTH_EMAIL_PATTERN.test(oldEmail)) {
      email = oldEmail;
    } else if (oldEmail === 'tg_' + telegramId + '@telegram.ryadom.local') {
      const migrated = await admin.auth.admin.updateUserById(existing.data.id, {
        email,
        email_confirm: true,
        user_metadata: { telegram_id: null, name: null, username: null, photo_url: null },
      });
      if (migrated.error) throw migrated.error;
    } else {
      throw new Error('Telegram profile identity mismatch');
    }
  }

  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  if (link.error) throw link.error;
  const userId = link.data.user?.id;
  if (!userId || !link.data.properties?.hashed_token || (existing.data && userId !== existing.data.id)) {
    throw new Error('Telegram session identity mismatch');
  }

  const provision = await admin.from('users').upsert(
    { id: userId, telegram_id: telegramId, name },
    { onConflict: 'telegram_id', ignoreDuplicates: true },
  );
  if (provision.error) throw new Error('Telegram profile provisioning failed');

  const profile = await admin.from('users').update({ name })
    .eq('id', userId).eq('telegram_id', telegramId).eq('is_blocked', false).is('deleted_at', null)
    .select(PROFILE_FIELDS).maybeSingle();
  if (profile.error) throw new Error('Telegram profile update failed');
  if (!profile.data) throw new TelegramAccountBlocked(userId);

  const verified = await sessionClient.auth.verifyOtp({ token_hash: link.data.properties.hashed_token, type: 'email' });
  if (verified.error) throw verified.error;
  if (verified.data.user?.id !== userId || !verified.data.session) throw new Error('Telegram session verification failed');
  const { access_token, refresh_token } = verified.data.session;
  return { userId, session: { access_token, refresh_token } };
}
