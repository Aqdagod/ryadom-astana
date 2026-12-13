import { isAuthError, type AuthError } from 'npm:@supabase/supabase-js@2.120.0';
import { enforceRequestLimit, requestIdentity } from '../_shared/data-api.ts';
import {
  issueTelegramSession, TelegramAccountBlocked, telegramAuthClients, telegramDisplayName, widgetKey,
} from '../_shared/telegram-auth.ts';
import { newWebToken, openWebSession, webBrowserKeyHash, webTokenPattern } from '../_shared/web-login.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Expose-Headers': 'Retry-After',
};

const widgetKeys = ['id', 'first_name', 'last_name', 'username', 'photo_url', 'auth_date', 'hash'];
const MAX_AUTH_AGE_SECONDS = 5 * 60;
const MAX_FUTURE_SKEW_SECONDS = 30;
const encoder = new TextEncoder();
const hmac = { name: 'HMAC', hash: 'SHA-256' };

function jsonResponse(body: unknown, status = 200, headers: HeadersInit = {}) {
  return Response.json(body, {
    status,
    headers: { ...corsHeaders, 'Cache-Control': 'no-store', ...headers },
  });
}

function authFailure(error: AuthError | null) {
  if (error?.status === 429) {
    return jsonResponse({ code: 'RATE_LIMIT_EXCEEDED', message: 'Слишком много запросов' }, 429);
  }
  if (error?.status === 401 || error?.code === 'otp_expired') {
    return jsonResponse({ code: 'SESSION_EXPIRED', message: 'Войдите через Telegram повторно' }, 401);
  }
  if (error?.status === 403 || error?.code === 'user_banned') {
    return jsonResponse({ code: 'FORBIDDEN', message: 'Недостаточно прав' }, 403);
  }
  return jsonResponse({ code: 'SERVICE_UNAVAILABLE', message: 'Вход временно недоступен' }, 503);
}

function parseSignature(hash: unknown) {
  if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/i.test(hash)) return null;
  return Uint8Array.from(hash.match(/../g)!, (pair) => Number.parseInt(pair, 16));
}

function isTelegramId(id: unknown): id is string | number {
  return (typeof id === 'string' || typeof id === 'number')
    && /^[1-9][0-9]{0,15}$/.test(String(id)) && Number.isSafeInteger(Number(id));
}

function isAuthDate(date: unknown): date is string | number {
  return (typeof date === 'string' || typeof date === 'number')
    && /^[1-9][0-9]{0,12}$/.test(String(date));
}

function telegramProof(telegramId: string | number, authDate: string | number, firstName: unknown, lastName: unknown,
  signature: Uint8Array<ArrayBuffer>, signedData: string) {
  const name = telegramDisplayName(firstName, lastName);
  if (!name) return null;
  return {
    telegramId: String(telegramId),
    authDate: Number(authDate),
    name,
    signature,
    signedData,
  };
}

function parseWidgetPayload(body: Record<string, unknown>) {
  if (Object.keys(body).some((key) => !widgetKeys.includes(key))) return null;

  const { id, auth_date, hash } = body;
  const signature = parseSignature(hash);
  if (!isTelegramId(id) || !isAuthDate(auth_date) || !signature) return null;

  const fields: Record<string, string> = { id: String(id), auth_date: String(auth_date) };
  for (const key of ['first_name', 'last_name', 'username', 'photo_url']) {
    const value = body[key];
    if (value === undefined || value === null) continue;
    if (typeof value !== 'string' || value.length > 2048 || /[\r\n\u0000]/.test(value)) return null;
    fields[key] = value;
  }

  const signedData = Object.keys(fields).sort().map((key) => key + '=' + fields[key]).join('\n');
  return telegramProof(id, auth_date, fields.first_name, fields.last_name, signature, signedData);
}

function parseMiniAppPayload(initData: unknown) {
  if (typeof initData !== 'string' || !initData || initData.length > 16_384) return null;
  const params = new URLSearchParams(initData);
  const keys = [...params.keys()];
  if (new Set(keys).size !== keys.length || [...params].some(([key, value]) =>
    !/^[a-z][a-z0-9_]*$/.test(key) || /[\r\n\u0000]/.test(value))) return null;

  const signature = parseSignature(params.get('hash'));
  const authDate = params.get('auth_date');
  const rawUser = params.get('user');
  if (!signature || !isAuthDate(authDate) || !rawUser) return null;

  let user: unknown;
  try { user = JSON.parse(rawUser); }
  catch { return null; }
  if (!user || typeof user !== 'object' || Array.isArray(user)) return null;
  const { id, first_name, last_name } = user as Record<string, unknown>;
  if (typeof id !== 'number' || !isTelegramId(id)) return null;

  params.delete('hash');
  params.sort();
  const signedData = [...params].map(([key, value]) => key + '=' + value).join('\n');
  return telegramProof(id, authDate, first_name, last_name, signature, signedData);
}

async function miniAppKey(botToken: string) {
  const seed = await crypto.subtle.importKey('raw', encoder.encode('WebAppData'), hmac, false, ['sign']);
  const secret = await crypto.subtle.sign('HMAC', seed, encoder.encode(botToken));
  return crypto.subtle.importKey('raw', secret, hmac, false, ['verify']);
}

async function handleWebLogin(input: Record<string, unknown>, admin: ReturnType<typeof telegramAuthClients>['admin'], botToken: string) {
  if (input.action === 'init_web_login') {
    const bot = Deno.env.get('TELEGRAM_BOT_USERNAME') || 'ryadom_astana_bot';
    if (!/^[A-Za-z0-9_]{5,32}$/.test(bot)) return authFailure(null);
    const token = newWebToken();
    const browser_key = newWebToken();
    const result = await admin.from('web_login_sessions').insert({
      token, browser_key_hash: await webBrowserKeyHash(browser_key),
    });
    if (result.error) return authFailure(null);
    return jsonResponse({ token, browser_key, bot_url: 'https://t.me/' + bot + '?start=web_' + token });
  }

  const { token, browser_key } = input;
  if (typeof token !== 'string' || !webTokenPattern.test(token)
    || typeof browser_key !== 'string' || !webTokenPattern.test(browser_key)) {
    return jsonResponse({ code: 'VALIDATION_FAILED', message: 'Неверные данные входа' }, 400);
  }

  const { data, error } = await admin.rpc('consume_web_login', { p_token: token, p_browser_key_hash: await webBrowserKeyHash(browser_key) });
  if (error) return authFailure(null);
  if (data?.status === 'pending') return jsonResponse({ status: 'pending' });
  if (data?.status === 'expired') return jsonResponse({ code: 'SESSION_EXPIRED', message: 'Ссылка для входа больше не действует' }, 401);
  if (data?.status === 'blocked') return jsonResponse({ code: 'USER_DEACTIVATED', message: 'Аккаунт заблокирован' }, 403);
  if (data?.status !== 'confirmed' || typeof data.session_token !== 'string') return authFailure(null);
  return jsonResponse(await openWebSession(data.session_token, token, botToken));
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ code: 'METHOD_NOT_ALLOWED' }, 405, { Allow: 'POST, OPTIONS' });

  try {
    const identity = await requestIdentity(req);
    const limited = await enforceRequestLimit(req, identity.userId);
    if (limited) return limited;
    const body: unknown = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return jsonResponse({ code: 'VALIDATION_FAILED', message: 'Неверный формат запроса' }, 400);
    }
    const input = body as Record<string, unknown>;

    const { admin, sessionClient } = telegramAuthClients();
    const fromMiniApp = 'initData' in input;
    if (input.action === 'init_web_login' || input.action === 'poll_web_login') {
      const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN');
      return botToken ? await handleWebLogin(input, admin, botToken) : authFailure(null);
    }
    if (input.action === 'delete-account' && !fromMiniApp) {
      if (!identity.userId) return jsonResponse({ code: 'UNAUTHORIZED', message: 'Требуется вход' }, 401);
      const { data, error } = await sessionClient.auth.getUser(identity.bearer);
      if (error?.status && (error.status === 429 || error.status >= 500)) return authFailure(error);
      if (data.user?.id !== identity.userId) {
        return jsonResponse({ code: 'UNAUTHORIZED', message: 'Сессия недействительна' }, 401);
      }

      const deletion = await admin.rpc('anonymize_telegram_account', { p_user_id: identity.userId });
      if (deletion.error?.code === 'PT401') {
        return jsonResponse({ code: 'UNAUTHORIZED', message: 'Сессия недействительна' }, 401);
      }
      if (deletion.error?.code === 'PT403') {
        return jsonResponse({ code: 'FORBIDDEN', message: 'Профиль недоступен' }, 403);
      }
      if (deletion.error) {
        return jsonResponse({ code: 'SERVICE_UNAVAILABLE', message: 'Удаление аккаунта временно недоступно' }, 503);
      }
      return jsonResponse({ deleted: true });
    }

    const proof = fromMiniApp
      ? Object.keys(input).length === 1 ? parseMiniAppPayload(input.initData) : null
      : parseWidgetPayload(input);
    if (!proof) return jsonResponse({ code: 'VALIDATION_FAILED', message: 'Неверные данные Telegram' }, 400);
    const age = Math.floor(Date.now() / 1000) - proof.authDate;
    if (age > MAX_AUTH_AGE_SECONDS || age < -MAX_FUTURE_SKEW_SECONDS) {
      return jsonResponse({ code: 'SESSION_EXPIRED', message: 'Подтверждение Telegram истекло' }, 401);
    }

    const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN');
    if (!botToken) return authFailure(null);
    const key = await widgetKey(botToken);
    const verificationKey = fromMiniApp ? await miniAppKey(botToken) : key;
    if (!await crypto.subtle.verify('HMAC', verificationKey, proof.signature, encoder.encode(proof.signedData))) {
      return jsonResponse({ code: 'UNAUTHORIZED', message: 'Неверная подпись Telegram' }, 401);
    }

    const { session } = await issueTelegramSession(admin, sessionClient, proof.telegramId, proof.name, key);
    return jsonResponse(session);
  } catch (error) {
    if (error instanceof TelegramAccountBlocked) {
      return jsonResponse({ code: 'USER_DEACTIVATED', message: 'Аккаунт заблокирован' }, 403);
    }
    return authFailure(isAuthError(error) ? error : null);
  }
});
