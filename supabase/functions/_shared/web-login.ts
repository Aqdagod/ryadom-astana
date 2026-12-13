import {
  issueTelegramSession, TelegramAccountBlocked, telegramAuthClients, widgetKey, type AuthSessionPayload,
} from './telegram-auth.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
export const webTokenPattern = /^[A-Za-z0-9_-]{43}$/;
type WebLoginAdmin = ReturnType<typeof telegramAuthClients>['admin'];
type Confirmation = 'confirmed' | 'blocked' | 'expired';

export function newWebToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export async function webBrowserKeyHash(value: string) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function webSessionKey(botToken: string) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(botToken), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: encoder.encode('ryadom'), info: encoder.encode('web-login-session:v1') },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

async function sealSession(session: AuthSessionPayload, token: string, botToken: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(token) },
    await webSessionKey(botToken), encoder.encode(JSON.stringify(session)),
  ));
  return btoa(String.fromCharCode(...iv, ...ciphertext));
}

export async function openWebSession(sealed: string, token: string, botToken: string): Promise<AuthSessionPayload> {
  const bytes = Uint8Array.from(atob(sealed), character => character.charCodeAt(0));
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: encoder.encode(token) },
    await webSessionKey(botToken), bytes.slice(12),
  );
  return JSON.parse(decoder.decode(plaintext));
}

async function completedConfirmation(admin: WebLoginAdmin, token: string, telegramId: string): Promise<Confirmation> {
  const { data, error } = await admin.from('web_login_sessions').select('user_id')
    .eq('token', token).in('status', ['confirmed', 'consumed']).gt('expires_at', new Date().toISOString()).maybeSingle();
  if (error) throw new Error('Web login lookup failed');
  if (!data?.user_id) return 'expired';
  const profile = await admin.from('users').select('is_blocked').eq('id', data.user_id)
    .eq('telegram_id', telegramId).is('deleted_at', null).maybeSingle();
  if (profile.error) throw new Error('Web login profile lookup failed');
  return !profile.data ? 'expired' : profile.data.is_blocked ? 'blocked' : 'confirmed';
}

export async function confirmWebLogin(token: string, telegramId: string, name: string, botToken: string): Promise<Confirmation> {
  const { admin, sessionClient } = telegramAuthClients();
  const claimId = crypto.randomUUID();
  const now = new Date().toISOString();
  const result = await admin.from('web_login_sessions')
    .update({ claim_id: claimId, claim_until: new Date(Date.now() + 60_000).toISOString() })
    .eq('token', token).eq('status', 'pending').gt('expires_at', now)
    .or('claim_until.is.null,claim_until.lte.' + now).select('token').maybeSingle();
  if (result.error) throw new Error('Web login reservation failed');
  if (!result.data) return completedConfirmation(admin, token, telegramId);

  try {
    let userId: string;
    let sealed: string | null = null;
    try {
      const issued = await issueTelegramSession(admin, sessionClient, telegramId, name, await widgetKey(botToken));
      userId = issued.userId;
      sealed = await sealSession(issued.session, token, botToken);
    } catch (error) {
      if (!(error instanceof TelegramAccountBlocked)) throw error;
      userId = error.userId;
    }
    const saved = await admin.from('web_login_sessions')
      .update({ user_id: userId, status: 'confirmed', session_token: sealed, claim_id: null, claim_until: null })
      .eq('token', token).eq('status', 'pending').eq('claim_id', claimId)
      .gt('expires_at', new Date().toISOString()).select('token').maybeSingle();
    if (saved.error) throw new Error('Web login confirmation failed');
    return !saved.data ? 'expired' : sealed ? 'confirmed' : 'blocked';
  } catch (error) {
    await admin.from('web_login_sessions').update({ claim_id: null, claim_until: null })
      .eq('token', token).eq('status', 'pending').eq('claim_id', claimId);
    throw error;
  }
}
