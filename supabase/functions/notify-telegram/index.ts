import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import { telegramSend, type TelegramMessage } from './telegram.ts';
import { gatewayHeader, gatewaySecret } from '../_shared/data-api.ts';
import { telegramDisplayName } from '../_shared/telegram-auth.ts';
import { confirmWebLogin, webTokenPattern } from '../_shared/web-login.ts';

const url = Deno.env.get('SUPABASE_URL') ?? '';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const publicKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const appUrl = Deno.env.get('APP_URL') ?? '';
const dispatchSecret = Deno.env.get('TELEGRAM_DISPATCH_SECRET') ?? '';
const webhookSecret = Deno.env.get('TELEGRAM_WEBHOOK_SECRET') ?? '';

type Notification = {
  id: string;
  delivery_token: string;
  telegram_id: string;
  language: 'ru' | 'kz';
  type: 'event_approved' | 'event_rejected' | 'event_changed' | 'event_cancelled' | 'weekly_digest';
  event_id: string | null;
  event_title: string | null;
  rejection_reason: string | null;
  digest_items: DigestItem[] | null;
};

type DigestItem = { id: string; title: string; starts_at: string };

const labels = {
  ru: {
    event_approved: 'Событие опубликовано',
    event_rejected: 'Событие отклонено',
    event_changed: 'Изменились время или место события',
    event_cancelled: 'Событие отменено',
    open: 'Открыть «Рядом»',
    openMap: 'Открыть карту Астаны',
    miniAppLogin: 'Нажмите кнопку ниже, чтобы открыть карту и войти через Telegram.',
    webLoginDone: 'Вход на сайт Рядом выполнен! Вернитесь во вкладку браузера.',
    webLoginExpired: 'Ссылка для входа больше не действует. Начните вход заново на сайте.',
    webLoginSite: 'Открыть сайт «Рядом»',
    linked: 'Ваш профиль «Рядом» связан с этим чатом. Служебные уведомления будут приходить сюда.',
    unlinked: 'Откройте «Рядом» и войдите через Telegram, чтобы получать уведомления в этом чате.',
    blocked: 'Доступ к профилю «Рядом» ограничен.',
    today: 'События сегодня',
    weekend: 'События на выходных',
    free: 'Бесплатные события',
    nearby: 'События рядом в ближайшие 3 часа',
    empty: 'Подходящих событий пока нет.',
    weekly_digest: 'Что в Астане на выходных бесплатно',
    digestCommands: '/subscribe — получать дайджест, /unsubscribe — отписаться.',
    digestOn: 'Вы подписались на еженедельный дайджест.',
    digestOff: 'Вы отписались от еженедельного дайджеста.',
  },
  kz: {
    event_approved: 'Оқиға жарияланды',
    event_rejected: 'Оқиға қабылданбады',
    event_changed: 'Оқиғаның уақыты немесе орны өзгерді',
    event_cancelled: 'Оқиға тоқтатылды',
    open: '«Рядом» қолданбасын ашу',
    openMap: 'Астана картасын ашу',
    miniAppLogin: 'Картаны ашып, Telegram арқылы кіру үшін төмендегі батырманы басыңыз.',
    webLoginDone: '«Рядом» сайтына кірдіңіз! Браузер қойындысына оралыңыз.',
    webLoginExpired: 'Кіру сілтемесінің мерзімі өтті. Сайтта кіруді қайта бастаңыз.',
    webLoginSite: '«Рядом» сайтын ашу',
    linked: '«Рядом» профиліңіз осы чатқа байланыстырылған. Қызметтік хабарламалар осында келеді.',
    unlinked: 'Осы чатта хабарламалар алу үшін «Рядом» қолданбасын ашып, Telegram арқылы кіріңіз.',
    blocked: '«Рядом» профиліне қол жеткізу шектелген.',
    today: 'Бүгінгі оқиғалар',
    weekend: 'Демалыс күндеріндегі оқиғалар',
    free: 'Тегін оқиғалар',
    nearby: 'Алдағы 3 сағатта жақын жерде өтетін оқиғалар',
    empty: 'Әзірге сәйкес оқиғалар жоқ.',
    weekly_digest: 'Демалыста Астанада қандай тегін шаралар өтеді',
    digestCommands: '/subscribe — дайджестке жазылу, /unsubscribe — жазылымнан бас тарту.',
    digestOn: 'Апталық дайджестке жазылдыңыз.',
    digestOff: 'Апталық дайджест жазылымынан бас тарттыңыз.',
  },
} as const;

const clientOptions = { auth: { autoRefreshToken: false, persistSession: false } };
type CatalogEvent = { title: string; starts_at: string; address: string };
type Database = {
  public: {
    Tables: {
      users: {
        Row: { telegram_id: string | null; deleted_at: string | null; language: 'ru' | 'kz'; is_blocked: boolean };
        Insert: never;
        Update: { weekly_digest_enabled: boolean };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      claim_telegram_notifications: { Args: { p_limit: number }; Returns: Notification[] };
      finish_telegram_notification: {
        Args: { p_id: string; p_delivery_token: string; p_outcome: string; p_error: string | null; p_retry_after: number | null };
        Returns: boolean;
      };
      claim_weekly_digest_channel: {
        Args: Record<never, never>;
        Returns: { week: string; delivery_token: string; chat_id: string; items: DigestItem[] }[];
      };
      finish_weekly_digest_channel: {
        Args: { p_week: string; p_delivery_token: string; p_outcome: string; p_error: string | null; p_retry_after: number | null };
        Returns: boolean;
      };
      claim_poster_withdrawals: {
        Args: Record<never, never>;
        Returns: { object_name: string; lease_token: string }[];
      };
      finish_poster_withdrawal: { Args: { p_object_name: string; p_lease_token: string }; Returns: boolean };
      get_nearby_events: { Args: { user_lat: number; user_lng: number }; Returns: CatalogEvent[] };
      get_events_in_bbox: { Args: { p_from?: string; p_until?: string; p_price: string; p_limit: number }; Returns: CatalogEvent[] };
    };
  };
};
const databaseClient = (key: string, headers?: Record<string, string>) => createClient<Database>(url, key, {
  ...clientOptions,
  global: { headers },
});
type DatabaseClient = ReturnType<typeof databaseClient>;

function constantTimeEqual(value: string | null, expected: string): boolean {
  if (!value || !expected || value.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++) difference |= value.charCodeAt(i) ^ expected.charCodeAt(i);
  return difference === 0;
}

function button(text: string, target: URL, webApp = false): TelegramMessage['reply_markup'] {
  return { inline_keyboard: [[webApp ? { text, web_app: { url: target.href } } : { text, url: target.href }]] };
}

function digestMessage(chatId: string, items: DigestItem[], app: URL, language: 'ru' | 'kz'): TelegramMessage {
  const t = labels[language];
  const opens = new Intl.DateTimeFormat(language === 'kz' ? 'kk-KZ' : 'ru-RU', {
    timeZone: 'Asia/Almaty', weekday: 'short', hour: '2-digit', minute: '2-digit',
  });
  const rows = items.map((item) => {
    const target = new URL(app);
    target.searchParams.set('event', item.id);
    return { text: [...item.title].slice(0, 48).join(''), url: target.href };
  });
  return {
    chat_id: chatId,
    text: [t.weekly_digest, '', ...(items.length
      ? items.map((item) => item.title + ' · ' + opens.format(new Date(item.starts_at))) : [t.empty])].join('\n'),
    reply_markup: { inline_keyboard: [...rows.map((row) => [row]), [{ text: t.open, url: app.href }]] },
  };
}

function notificationMessage(item: Notification, app: URL): TelegramMessage {
  if (item.type === 'weekly_digest') return digestMessage(item.telegram_id, item.digest_items ?? [], app, item.language);
  const t = labels[item.language];
  const text = [t[item.type], item.event_title, item.rejection_reason].filter(Boolean).join('\n\n');
  const link = new URL(app);
  if (item.type === 'event_approved' && item.event_id) link.searchParams.set('event', item.event_id);
  return {
    chat_id: item.telegram_id,
    text: [...text].slice(0, 4096).join(''),
    reply_markup: button(t.open, link),
  };
}

async function dispatch(admin: DatabaseClient, app: URL): Promise<Response> {
  const background = Promise.all([dispatchDigestChannel(admin, app), withdrawPosters(admin)]);
  const { data, error } = await admin.rpc('claim_telegram_notifications', { p_limit: 8 });
  if (error) {
    console.error('Telegram queue claim failed', error.code);
    await background;
    return Response.json({ error: 'QUEUE_UNAVAILABLE' }, { status: 503 });
  }

  const groups = new Map<string, Notification[]>();
  for (const item of data ?? []) {
    const group = groups.get(item.telegram_id) ?? [];
    group.push(item);
    groups.set(item.telegram_id, group);
  }

  const outcomes = await Promise.all([...groups.values()].map(async (group) => {
    let recorded = 0;
    for (const item of group) {
      const delivery = await telegramSend(notificationMessage(item, app));
      const result = await admin.rpc('finish_telegram_notification', {
        p_id: item.id,
        p_delivery_token: item.delivery_token,
        p_outcome: delivery.outcome,
        p_error: delivery.error ?? null,
        p_retry_after: delivery.retryAfter ?? null,
      });
      if (delivery.outcome !== 'sent') console.warn('Telegram delivery', item.id, delivery.error);
      if (result.error || result.data !== true) console.error('Telegram queue completion failed', item.id, result.error?.code);
      else recorded++;
    }
    return recorded;
  }));
  const processed = outcomes.reduce((total, count) => total + count, 0);
  const claimed = (data ?? []).length;
  const completed = (await background).every(Boolean) && processed === claimed;
  return Response.json({ processed, claimed }, { status: completed ? 200 : 503 });
}

async function withdrawPosters(admin: DatabaseClient): Promise<boolean> {
  try {
    const { data, error } = await admin.rpc('claim_poster_withdrawals');
    if (error) throw error;
    const bucket = admin.storage.from('posters');
    const outcomes = await Promise.all((data ?? []).map(async (item) => {
      const { object_name: name, lease_token: lease } = item;
      const { error: moveError } = await bucket.move(name, name, { destinationBucket: 'withdrawn-posters' });
      if (moveError) {
        const exists = await bucket.exists(name);
        if (exists.data !== false) return false;
      }
      const result = await admin.rpc('finish_poster_withdrawal', { p_object_name: name, p_lease_token: lease });
      return !result.error && result.data === true;
    }));
    if (outcomes.every(Boolean)) return true;
  } catch {
    console.error('Poster withdrawal queue unavailable');
    return false;
  }
  console.error('Poster withdrawal will retry');
  return false;
}

async function dispatchDigestChannel(admin: DatabaseClient, app: URL): Promise<boolean> {
  try {
    const result = await admin.rpc('claim_weekly_digest_channel');
    if (result.error) throw result.error;
    const item = result.data?.[0];
    if (!item) return true;
    const delivery = await telegramSend(digestMessage(item.chat_id, item.items, app, 'ru'));
    const finished = await admin.rpc('finish_weekly_digest_channel', {
      p_week: item.week, p_delivery_token: item.delivery_token, p_outcome: delivery.outcome,
      p_error: delivery.error ?? null, p_retry_after: delivery.retryAfter ?? null,
    });
    if (delivery.outcome !== 'sent') console.warn('Telegram digest delivery', item.week, delivery.error);
    if (finished.error || !finished.data) throw finished.error ?? new Error('Invalid digest lease');
    return true;
  } catch {
    console.error('Telegram digest channel queue failed');
    return false;
  }
}

type TelegramUpdate = {
  message?: {
    from?: { id?: number; is_bot?: boolean; first_name?: string; last_name?: string };
    chat?: { id?: number; type?: string };
    text?: string;
    location?: { latitude: number; longitude: number };
  };
};

function dates(scope: 'today' | 'weekend') {
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Almaty' }).format(new Date());
  const midnight = new Date(day + 'T00:00:00+05:00').getTime();
  const weekday = new Date(day + 'T00:00:00Z').getUTCDay();
  const offset = scope === 'today' ? 0 : weekday === 0 ? -1 : 6 - weekday;
  return {
    p_from: new Date(midnight + offset * 86_400_000).toISOString(),
    p_until: new Date(midnight + (offset + (scope === 'today' ? 1 : 2)) * 86_400_000).toISOString(),
  };
}

async function handleUpdate(req: Request, admin: DatabaseClient, app: URL): Promise<Response> {
  let update: TelegramUpdate;
  try { update = await req.json(); }
  catch { return Response.json({ error: 'INVALID_UPDATE' }, { status: 400 }); }
  const message = update?.message;
  const id = message?.from?.id;
  if (!message || message.chat?.type !== 'private' || id !== message.chat.id || message.from?.is_bot !== false ||
      typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
    return Response.json({ ok: true });
  }
  const text = typeof message.text === 'string' ? message.text.trim() : '';
  const command = text.split(/\s/, 1)[0].split('@', 1)[0].toLowerCase();
  const search = command === '/today' || text === '📅 Сегодня' ? 'today'
    : command === '/weekend' || text === '🎉 На выходных' ? 'weekend'
    : command === '/free' || text === '🆓 Бесплатно' ? 'free'
    : message.location ? 'nearby' : null;
  const changeSubscription = command === '/subscribe' || command === '/unsubscribe';
  if (!search && !changeSubscription && !['/start', '/status', '/app'].includes(command)) return Response.json({ ok: true });

  const { data: profile, error } = await admin.from('users').select('language, is_blocked')
    .eq('telegram_id', String(id)).is('deleted_at', null).maybeSingle();
  if (error) return Response.json({ error: 'PROFILE_UNAVAILABLE' }, { status: 503 });
  const lang = profile?.language === 'kz' ? 'kz' : 'ru';
  const t = labels[lang];
  const webStart = command === '/start' && /^\/start(?:@\w+)?\s+web_(\S*)$/i.exec(text);
  if (webStart) {
    const token = webStart[1];
    const name = telegramDisplayName(message.from?.first_name, message.from?.last_name);
    const result = webTokenPattern.test(token) && name
      ? await confirmWebLogin(token, String(id), name, Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '')
      : 'expired';
    const sent = await telegramSend({
      chat_id: String(id),
      text: result === 'confirmed' ? t.webLoginDone : result === 'blocked' ? t.blocked : t.webLoginExpired,
      reply_markup: result === 'confirmed' ? button(t.webLoginSite, app) : undefined,
    });
    return Response.json({ ok: sent.outcome === 'sent' }, { status: sent.outcome === 'retry' ? 503 : 200 });
  }
  const opensMiniApp = command === '/start' || command === '/app';
  let body: string = command === '/app' ? t.open : profile?.is_blocked ? t.blocked
    : profile ? t.linked : opensMiniApp ? t.miniAppLogin : t.unlinked;

  if (profile && !profile.is_blocked) {
    if (command === '/start') body += '\n\n' + t.digestCommands;
    if (changeSubscription) {
      const enabled = command === '/subscribe';
      const saved = await admin.from('users').update({ weekly_digest_enabled: enabled })
        .eq('telegram_id', String(id)).eq('is_blocked', false).is('deleted_at', null)
        .select('telegram_id').maybeSingle();
      if (saved.error) return Response.json({ error: 'SUBSCRIPTION_UNAVAILABLE' }, { status: 503 });
      body = saved.data ? (enabled ? t.digestOn : t.digestOff) : t.unlinked;
    }
  }

  if (search) {
    const publicCatalog = databaseClient(publicKey, { [gatewayHeader]: gatewaySecret });
    const location = message.location;
    const result = search === 'nearby' && location
      ? await publicCatalog.rpc('get_nearby_events', { user_lat: location.latitude, user_lng: location.longitude })
      : await publicCatalog.rpc('get_events_in_bbox', {
        ...(search === 'today' || search === 'weekend' ? dates(search) : { p_from: new Date().toISOString() }),
        p_price: search === 'free' ? 'free' : 'all',
        p_limit: 5,
      });
    if (result.error) return Response.json({ error: 'CATALOG_UNAVAILABLE' }, { status: 503 });
    const time = new Intl.DateTimeFormat(lang === 'kz' ? 'kk-KZ' : 'ru-RU', {
      timeZone: 'Asia/Almaty', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
    });
    const rows = result.data ?? [];
    body = [t[search], ...(rows.length
      ? rows.map((row) => row.title + ' · ' + time.format(new Date(row.starts_at)) + '\n' + row.address)
      : [t.empty])].join('\n\n');
  }

  const sent = await telegramSend({
    chat_id: String(id),
    text: [...body].slice(0, 4096).join(''),
    reply_markup: button(opensMiniApp ? t.openMap : t.open, app, opensMiniApp),
  });
  if (sent.outcome !== 'sent') console.warn('Telegram command delivery', sent.error);
  return Response.json({ ok: sent.outcome === 'sent' }, { status: sent.outcome === 'retry' ? 503 : 200 });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });

  const fromCron = constantTimeEqual(req.headers.get('x-ryadom-dispatch-secret'), dispatchSecret);
  const fromTelegram = constantTimeEqual(req.headers.get('x-telegram-bot-api-secret-token'), webhookSecret);
  if (!fromCron && !fromTelegram) return Response.json({ error: 'UNAUTHORIZED' }, { status: 401 });

  let app: URL;
  try { app = new URL(appUrl); }
  catch { return Response.json({ error: 'APP_URL_UNAVAILABLE' }, { status: 503 }); }
  if (app.protocol !== 'https:' || !url || !serviceKey || !publicKey || !Deno.env.get('TELEGRAM_BOT_TOKEN')) {
    return Response.json({ error: 'CONFIGURATION_UNAVAILABLE' }, { status: 503 });
  }

  try {
    const admin = databaseClient(serviceKey);
    return await (fromCron ? dispatch(admin, app) : handleUpdate(req, admin, app));
  } catch {
    console.error('Telegram worker failed');
    return Response.json({ error: 'SERVICE_UNAVAILABLE' }, { status: 503 });
  }
});
