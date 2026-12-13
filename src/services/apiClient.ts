import { FunctionsHttpError } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type {
  AdminOverview, ApiError, ApiErrorCode, ApiResponse, Attendance, AuditEntry, Category, CategoryInput, Event, EventDraftInput,
  EventDuplicate, EventFilters, EventSource, EventStatus, Favorite, GeoPoint, MapBounds,
  NearbyEventResult, Notification, PublicAuthor, PublicEvent, Report, ReportReason,
  Source, Subscription, User, UserRole,
} from '../types/database';
import { almatyTimelineRange, ASTANA_CENTER, ASTANA_DISTRICTS, haversineKm, isWithinAstana } from '../utils/time';
import { DESCRIPTION_LIMIT, httpsEventLink, REPORT_COMMENT_LIMIT } from '../utils/eventCard';
import { posterIssue } from '../utils/poster';

export interface DatabaseState {
  currentUser: User | null;
  publicAuthors: PublicAuthor[];
  categories: Category[];
  events: Event[];
  attendances: Attendance[];
  favorites: Favorite[];
  subscriptions: Subscription[];
  reports: Report[];
  sources: Source[];
  notifications: Notification[];
  catalogVersion: number;
}

export interface TelegramWidgetPayload {
  id: number | string;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date: number | string;
  hash: string;
}

type TelegramAuthPayload = TelegramWidgetPayload | { initData: string };
type AuthSessionPayload = { access_token: string; refresh_token: string };
export type WebLoginChallenge = { token: string; browser_key: string; bot_url: string };
type AuthRequest = TelegramAuthPayload | { action: 'delete-account' | 'init_web_login' }
  | { action: 'poll_web_login'; token: string; browser_key: string };

type AuthorRow = Omit<PublicAuthor, 'avatar_initials'>;
type UserRow = Omit<User, 'avatar_initials'>;
type CategoryRow = Pick<Category, 'id' | 'slug' | 'name_ru' | 'name_kz'> & {
  icon?: string | null;
  is_active?: boolean;
  sort_order?: number;
};
type EventRow = Omit<Event, 'district' | 'source_url' | 'is_auto_collected' | 'attendees_count' | 'poster_url'> & {
  poster_url: string | null;
};
type PublicEventRow = EventRow & {
  author_name: string;
  category_slug: string;
  category_name_ru: string;
  category_name_kz: string;
  attendees_count: number;
  source_url: string | null;
  distance_m: number | null;
};
type SubscriptionRow = Omit<Subscription, 'target_type' | 'target_id'> & {
  type: Subscription['target_type'];
  category_id: string | null;
  author_id: string | null;
};
type NotificationRow = Pick<Notification, 'id' | 'user_id' | 'type' | 'event_id' | 'created_at'> & {
  read_at: string | null;
  event_title: string | null;
  rejection_reason: string | null;
};

const USER_FIELDS = 'id, telegram_id, name, role, is_blocked, created_at';
const CATEGORY_FIELDS = 'id, slug, name_ru, name_kz, icon, sort_order, is_active';
export const ADMIN_PAGE_SIZE = 20;

interface SavedEvent {
  event: Event;
  posterCleanupFailed: boolean;
}

const EMPTY_STATE: DatabaseState = {
  currentUser: null,
  publicAuthors: [],
  categories: [],
  events: [],
  attendances: [],
  favorites: [],
  subscriptions: [],
  reports: [],
  sources: [],
  notifications: [],
  catalogVersion: 0,
};

const CATEGORY_STYLES: Record<string, [string, string]> = {
  education: ['📚', '#4338CA'],
  tech: ['💻', '#0369A1'],
  culture: ['🎨', '#7E22CE'],
  music: ['🎵', '#A21CAF'],
  cinema: ['🎬', '#475569'],
  sport: ['⚽', '#15803D'],
  clubs: ['🧩', '#0F766E'],
  markets: ['🛍️', '#B45309'],
  volunteering: ['🤝', '#047857'],
  food: ['🍽️', '#B91C1C'],
  family: ['🎈', '#BE185D'],
  business: ['🏪', '#6D28D9'],
  meetups: ['📍', '#1D4ED8'],
};

const NOTIFICATION_TITLES: Record<Notification['type'], [string, string]> = {
  event_approved: ['Событие опубликовано', 'Оқиға жарияланды'],
  event_rejected: ['Событие отклонено', 'Оқиға қабылданбады'],
  event_changed: ['Событие изменено', 'Оқиға өзгертілді'],
  event_cancelled: ['Событие отменено', 'Оқиға тоқтатылды'],
  new_from_subscription: ['Новое событие по подписке', 'Жазылым бойынша жаңа оқиға'],
  reminder: ['Напоминание о событии', 'Оқиға туралы еске салу'],
  weekly_digest: ['Дайджест событий', 'Оқиғалар дайджесті'],
};

class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ApiErrorCode,
    message: string,
    public readonly retryAfter?: number,
  ) {
    super(message);
  }
}

function makeError(status: number, code: ApiErrorCode, message: string, retryAfter?: number): ApiError {
  return {
    type: '/errors/' + code.toLowerCase().replace(/_/g, '-'),
    title: message,
    status,
    code,
    detail: message,
    traceId: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    message,
    retryAfter,
  };
}

function toApiError(err: unknown): ApiError {
  if (err instanceof AppError) return makeError(err.status, err.code, err.message, err.retryAfter);

  const failure = err as { code?: string; status?: number; statusCode?: number | string; message?: string; details?: string } | null;
  const status = Number(failure?.status ?? failure?.statusCode ?? failure?.code?.replace(/^PT/, ''));
  if (status === 401 || failure?.code === 'PGRST301' || failure?.code === 'PGRST303') {
    return makeError(401, 'SESSION_EXPIRED', 'Войдите через Telegram повторно');
  }
  if (status === 403 || failure?.code === '42501') return makeError(403, 'FORBIDDEN', 'Недостаточно прав');
  if (status === 429) {
    const retry = failure?.details?.match(/^retry_after=(\d+)$/)?.[1];
    return makeError(429, 'RATE_LIMIT_EXCEEDED', 'Слишком много запросов. Повторите позже', retry ? Number(retry) : undefined);
  }
  if (status === 422) return makeError(422, 'INVALID_STATUS_TRANSITION', failure?.message || 'Действие недоступно');
  if (status === 409 || failure?.code === '23505') {
    return makeError(409, 'CONCURRENCY_CONFLICT', failure?.code === '23505' ? 'Запись уже существует' : failure?.message || 'Запись была изменена');
  }
  if (failure?.code === 'PGRST116') return makeError(404, 'NOT_FOUND', 'Запись не найдена');
  if (status === 400 || failure?.code === '23514' || failure?.code === '23503') {
    return makeError(400, 'VALIDATION_FAILED', status === 400 ? failure?.message || 'Проверьте данные' : 'Проверьте данные и статус события');
  }
  if (status === 413 || status === 415) return makeError(status, 'INVALID_FILE', 'Допустимы JPG, PNG и WebP до 5 МБ');
  return makeError(503, 'SERVICE_UNAVAILABLE', 'Сервис временно недоступен');
}

async function invokeAuth<T>(body: AuthRequest, signal?: AbortSignal): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>('auth-telegram', {
    body,
    signal,
    timeout: signal || 'initData' in body ? 15000 : undefined,
  });
  if (!error && data) return data;
  if (!(error instanceof FunctionsHttpError)) throw new AppError(503, 'SERVICE_UNAVAILABLE', 'Сервис временно недоступен');

  const response: Response = error.context;
  const payload = await response.json().catch(() => null) as { code?: string } | null;
  if (response.status === 401) throw new AppError(401, 'SESSION_EXPIRED', 'Подтвердите вход в Telegram повторно');
  if (response.status === 403) {
    if (payload?.code === 'USER_DEACTIVATED') throw new AppError(403, 'USER_DEACTIVATED', 'Аккаунт заблокирован');
    throw new AppError(403, 'FORBIDDEN', 'Недостаточно прав');
  }
  if (response.status === 429) {
    const header = response.headers.get('Retry-After');
    const seconds = header && /^\d+$/.test(header) ? Number(header) : undefined;
    throw new AppError(429, 'RATE_LIMIT_EXCEEDED', 'Слишком много запросов. Повторите позже', seconds);
  }
  if (response.status === 400) throw new AppError(400, 'VALIDATION_FAILED', 'Неверные данные Telegram');
  throw new AppError(503, 'SERVICE_UNAVAILABLE', 'Сервис временно недоступен');
}

function assertValidDraft(input: EventDraftInput) {
  const titleLength = [...input.title.trim()].length;
  if (titleLength < 3 || titleLength > 100) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Название должно быть от 3 до 100 символов');
  }
  const start = Date.parse(input.starts_at);
  const end = Date.parse(input.ends_at);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Время окончания должно быть позже начала');
  }
  if (start < Date.now()) throw new AppError(400, 'VALIDATION_FAILED', 'Дата начала не может быть в прошлом');
  if (!isWithinAstana(input.lat, input.lng)) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Точка должна находиться в пределах Астаны');
  }
  if (!Number.isFinite(input.price) || input.price < 0) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Цена не может быть отрицательной');
  }
  if (!input.category_id || !input.address.trim()) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Укажите категорию и адрес');
  }
  if ([...input.description.trim()].length > DESCRIPTION_LIMIT) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Описание не должно превышать 4000 символов');
  }
  if (input.external_url?.trim() && !httpsEventLink(input.external_url)) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Укажите действительную HTTPS-ссылку');
  }
}

function withInitials<T extends AuthorRow>(person: T): T & PublicAuthor {
  const initials = person.name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join('');
  return { ...person, avatar_initials: initials.toUpperCase() };
}

function toCategory(row: CategoryRow): Category {
  const [icon, color] = CATEGORY_STYLES[row.slug] ?? ['✨', '#4338CA'];
  return {
    ...row,
    icon: row.icon ?? icon,
    custom_icon: row.icon ?? null,
    color,
    bg_soft: color + '14',
    text_color: color,
    is_active: row.is_active ?? true,
    sort_order: row.sort_order ?? 0,
  };
}

function toEvent(row: EventRow, sourceUrl?: string | null, attendees_count = 0): Event {
  const district = ASTANA_DISTRICTS.reduce((closest, candidate) =>
    haversineKm(row.lat, row.lng, candidate.lat, candidate.lng) <
      haversineKm(row.lat, row.lng, closest.lat, closest.lng) ? candidate : closest
  );
  return {
    ...row,
    poster_url: row.poster_url ?? undefined,
    district: district.name_ru.split(' (')[0],
    source_url: sourceUrl ?? undefined,
    is_auto_collected: Boolean(sourceUrl),
    attendees_count,
  };
}

function toPublicEvent(row: PublicEventRow, categories: ReadonlyMap<string, Category>): PublicEvent {
  const { author_name, category_slug, category_name_ru, category_name_kz, attendees_count, source_url, distance_m, ...event } = row;
  return {
    ...toEvent(event, source_url, Number(attendees_count)),
    distanceKm: distance_m == null ? undefined : Math.round(distance_m / 100) / 10,
    author: withInitials({ id: event.author_id, name: author_name }),
    category: categories.get(event.category_id)
      ?? toCategory({ id: event.category_id, slug: category_slug, name_ru: category_name_ru, name_kz: category_name_kz }),
  };
}

class SupabaseApiClient {
  private state: DatabaseState = EMPTY_STATE;
  private userId: string | null = null;
  private refreshVersion = 0;
  private listeners = new Set<() => void>();

  constructor() {
    if (typeof window === 'undefined' || !isSupabaseConfigured) return;
    supabase.auth.onAuthStateChange((_event, session) => {
      this.setSessionUser(session?.user.id ?? null);
      window.setTimeout(() => void this.refresh(), 0);
    });

    supabase.channel('ryadom-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'events' }, () => void this.refresh())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, () => void this.refresh())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reports' }, () => void this.refresh())
      .subscribe();
  }

  private emit() {
    this.listeners.forEach((fn) => fn());
  }

  private setSessionUser(id: string | null) {
    if (this.userId === id) return;
    this.userId = id;
    this.refreshVersion++;
    this.state = { ...EMPTY_STATE, categories: this.state.categories, catalogVersion: this.state.catalogVersion + 1 };
    this.emit();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getSnapshot(): DatabaseState {
    return this.state;
  }

  private requireUser(): User {
    const user = this.state.currentUser;
    if (!user) throw new AppError(401, 'UNAUTHORIZED', 'Войдите через Telegram');
    if (user.is_blocked) throw new AppError(403, 'USER_DEACTIVATED', 'Аккаунт заблокирован');
    return user;
  }

  private requireRole(role: Exclude<UserRole, 'guest'>): User {
    const user = this.requireUser();
    if (role !== user.role) throw new AppError(403, 'FORBIDDEN', 'Недостаточно прав');
    return user;
  }

  private async run<T>(work: () => Promise<T>): Promise<ApiResponse<T>> {
    try {
      return { data: await work(), error: null };
    } catch (err) {
      const error = toApiError(err);
      return { data: error.code === 'EMPTY_LIST' ? [] as unknown as T : null, error };
    }
  }

  async refresh(): Promise<void> {
    if (!isSupabaseConfigured) return;
    const version = ++this.refreshVersion;
    const uid = this.userId;

    const [categories, profile] = await Promise.all([
      supabase.from('categories').select(CATEGORY_FIELDS).order('sort_order').order('name_ru').order('id'),
      uid ? supabase.from('users').select(USER_FIELDS).eq('id', uid).maybeSingle() : null,
    ]);
    if (version !== this.refreshVersion || categories.error || profile?.error) return;
    const me = profile?.data ? withInitials(profile.data as UserRow) : null;
    const role = me?.is_blocked ? null : me?.role;
    const [attendances, favorites, subscriptions, notifications, reports, sources] = await Promise.all([
      role === 'user' ? supabase.from('attendances').select('*').eq('user_id', uid) : null,
      role === 'user' ? supabase.from('favorites').select('*').eq('user_id', uid) : null,
      role === 'user' ? supabase.from('subscriptions').select('*').eq('user_id', uid) : null,
      role ? supabase.from('notifications').select('id, user_id, event_id, type, created_at, read_at, event_title, rejection_reason')
        .eq('user_id', uid).order('created_at', { ascending: false }) : null,
      role === 'moderator' ? supabase.from('reports').select('*').eq('status', 'open').order('created_at') : null,
      role === 'admin' ? supabase.from('sources').select('*').order('name') : null,
    ]);
    if ([attendances, favorites, subscriptions, notifications, reports, sources].some((result) => result?.error)) return;

    const linkedEventIds = [...new Set([
      ...(attendances?.data ?? []).map((row) => row.event_id),
      ...(favorites?.data ?? []).map((row) => row.event_id),
      ...(reports?.data ?? []).map((row) => row.event_id),
      ...(notifications?.data ?? []).flatMap((row) => row.event_id ? [row.event_id] : []),
    ])];
    const ownedOrQueued = role === 'user' ? 'author_id.eq.' + uid
      : role === 'moderator' ? 'status.eq.pending_moderation' : null;
    const eventSelectors = [ownedOrQueued, linkedEventIds.length && 'id.in.(' + linkedEventIds.join(',') + ')'].filter(Boolean);
    const privateResults = eventSelectors.length
      ? await supabase.from('events').select('*').or(eventSelectors.join(',')).order('starts_at')
      : null;
    if (privateResults?.error) return;
    const eventRows = (privateResults?.data ?? []) as EventRow[];
    const eventIds = eventRows.map((row) => row.id);
    const authorIds = [...new Set([
      ...eventRows.map((row) => row.author_id),
      ...(subscriptions?.data ?? []).flatMap((row) => row.author_id ? [row.author_id] : []),
    ])];

    const draftIds = eventRows.filter((row) => row.status === 'draft' && row.author_id === uid).map((row) => row.id);
    const queuedIds = role === 'moderator' ? eventRows.filter((row) => row.status === 'pending_moderation').map((row) => row.id) : [];
    const [authors, sourcesByEvent, counts, previousRejections, reviewed] = await Promise.all([
      authorIds.length ? supabase.from('public_authors').select('id, name').in('id', authorIds) : null,
      eventIds.length ? supabase.from('event_sources').select('*').in('event_id', eventIds).order('fetched_at') : null,
      eventIds.length ? supabase.from('event_attendance_counts').select('event_id, attendees_count').in('event_id', eventIds) : null,
      draftIds.length ? supabase.from('moderations').select('event_id, reason').in('event_id', draftIds)
        .eq('decision', 'rejected').order('created_at', { ascending: false }) : null,
      queuedIds.length ? supabase.from('moderations').select('event_id').in('event_id', queuedIds)
        .in('decision', ['approved', 'rejected']) : null,
    ]);

    if (version !== this.refreshVersion || [authors, sourcesByEvent, counts, previousRejections, reviewed].some((result) => result?.error)) return;
    const eventSources = (sourcesByEvent?.data || []) as EventSource[];
    const eventCounts = new Map(counts?.data?.map((entry) => [entry.event_id, Number(entry.attendees_count)]));
    const reviewedIds = new Set(reviewed?.data?.map((entry) => entry.event_id));
    const displayEvents = eventRows.map((row) => ({
      ...toEvent(row, eventSources.find((source) => source.event_id === row.id)?.original_url, eventCounts.get(row.id)),
      previous_rejection_reason: previousRejections?.data?.find((entry) => entry.event_id === row.id)?.reason ?? undefined,
      was_moderated: reviewedIds.has(row.id),
    }));
    const displayNotifications = ((notifications?.data || []) as NotificationRow[]).map((notification): Notification => {
      const event = displayEvents.find((item) => item.id === notification.event_id);
      const [ru, kz] = NOTIFICATION_TITLES[notification.type];
      const body = [notification.event_title ?? event?.title, notification.rejection_reason].filter(Boolean).join(' · ');
      return {
        ...notification,
        is_read: notification.read_at !== null,
        title_ru: ru,
        title_kz: kz,
        body_ru: body,
        body_kz: body,
      };
    });

    this.state = {
      currentUser: me,
      publicAuthors: ((authors?.data ?? []) as AuthorRow[]).map(withInitials),
      categories: categories.data ? (categories.data as CategoryRow[]).map(toCategory) : this.state.categories,
      events: displayEvents,
      attendances: (attendances?.data ?? []) as Attendance[],
      favorites: (favorites?.data ?? []) as Favorite[],
      subscriptions: ((subscriptions?.data ?? []) as SubscriptionRow[]).map((row) => ({
        id: row.id, user_id: row.user_id, created_at: row.created_at,
        target_type: row.type, target_id: (row.type === 'author' ? row.author_id : row.category_id)!,
      })),
      reports: (reports?.data ?? []) as Report[],
      sources: (sources?.data ?? []) as Source[],
      notifications: displayNotifications,
      catalogVersion: this.state.catalogVersion + 1,
    };
    this.emit();
  }

  async authTelegram(payload: TelegramAuthPayload): Promise<ApiResponse<User>> {
    return this.run(async () => this.installTelegramSession(await invokeAuth<AuthSessionPayload>(payload)));
  }

  async initWebLogin(signal: AbortSignal): Promise<ApiResponse<WebLoginChallenge>> {
    return this.run(() => invokeAuth<WebLoginChallenge>({ action: 'init_web_login' }, signal));
  }

  async pollWebLogin(challenge: WebLoginChallenge, signal: AbortSignal): Promise<ApiResponse<User | null>> {
    return this.run(async () => {
      const response = await invokeAuth<AuthSessionPayload | { status: 'pending' }>({
        action: 'poll_web_login', token: challenge.token, browser_key: challenge.browser_key,
      }, signal);
      if (signal.aborted) throw new DOMException('The login was cancelled', 'AbortError');
      return 'status' in response ? null : this.installTelegramSession(response);
    });
  }

  private async installTelegramSession(session: AuthSessionPayload): Promise<User> {
    const { data, error } = await supabase.auth.setSession(session);
    if (error) throw error;
    if (!data.user) throw new AppError(401, 'UNAUTHORIZED', 'Сессия недействительна');

    this.setSessionUser(data.user.id);
    const { data: profile, error: profileError, status } = await supabase.from('users')
      .select(USER_FIELDS).eq('id', data.user.id).single();
    if (this.userId !== data.user.id) throw new AppError(401, 'SESSION_EXPIRED', 'Войдите снова');
    if (profileError && status !== 406) throw { code: profileError.code, status };
    if (!profile || profile.is_blocked) {
      await this.logout();
      throw new AppError(403, 'USER_DEACTIVATED', 'Аккаунт недоступен');
    }

    const user = withInitials(profile as UserRow);
    this.state = { ...this.state, currentUser: user };
    this.emit();
    await this.refresh();
    return user;
  }

  async logout(): Promise<void> {
    await supabase.auth.signOut({ scope: 'local' });
    this.setSessionUser(null);
    await this.refresh();
  }

  async deleteAccount(): Promise<ApiResponse<boolean>> {
    return this.run(async () => {
      await invokeAuth<{ deleted: true }>({ action: 'delete-account' });
      await this.logout();
      return true;
    });
  }

  async searchPublicEvents(query: {
    bounds?: MapBounds;
    filters?: EventFilters;
    position?: GeoPoint | null;
    eventId?: string;
    authorId?: string;
    signal?: AbortSignal;
  }): Promise<ApiResponse<PublicEvent[]>> {
    return this.run(async () => {
      if (!isSupabaseConfigured) throw new AppError(503, 'SERVICE_UNAVAILABLE', 'Афиша временно недоступна');
      const filters = query.filters;
      const origin = filters ? query.position ?? ASTANA_CENTER : null;
      const pageSize = query.eventId ? 1 : 200;
      const args = {
        p_bbox: query.bounds,
        p_lat: origin?.[0],
        p_lng: origin?.[1],
        p_radius_m: filters?.radiusKm ? filters.radiusKm * 1000 : undefined,
        p_category_ids: filters?.categoryIds,
        p_price: filters?.price,
        p_min_price: filters?.minPrice,
        p_max_price: filters?.maxPrice,
        p_search: filters?.search.trim(),
        p_sort: filters?.sort,
        ...(filters ? almatyTimelineRange(filters.timeline) : {}),
        p_event_id: query.eventId,
        p_author_id: query.authorId,
        p_limit: pageSize,
      };
      const events = new Map<string, PublicEvent>();
      const categories = new Map(this.state.categories.map((category) => [category.id, category]));
      for (let offset = 0; ; offset += pageSize) {
        const request = supabase.rpc('get_events_in_bbox', { ...args, p_offset: offset });
        const { data, error } = await (query.signal ? request.abortSignal(query.signal) : request);
        if (error) throw error;
        for (const row of data as PublicEventRow[]) events.set(row.id, toPublicEvent(row, categories));
        if (query.eventId) {
          const event = events.get(query.eventId);
          if (!event) return [];
          const details = supabase.from('events').select('external_url').eq('id', query.eventId)
            .eq('status', 'published').gt('ends_at', new Date().toISOString());
          const { data: extra, error: detailError } = await (query.signal ? details.abortSignal(query.signal) : details).maybeSingle();
          if (detailError) throw detailError;
          return extra ? [{ ...event, external_url: extra.external_url }] : [];
        }
        if (data.length < pageSize) return [...events.values()];
      }
    });
  }

  async getNearbyEventsRPC(params: {
    lat: number;
    lng: number;
    radiusKm?: number;
    signal?: AbortSignal;
  }): Promise<ApiResponse<NearbyEventResult[]>> {
    return this.run(async () => {
      const request = supabase.rpc('get_nearby_events', {
        user_lat: params.lat,
        user_lng: params.lng,
        radius_km: params.radiusKm ?? 5,
      });
      const { data, error } = await (params.signal ? request.abortSignal(params.signal) : request);
      if (error) throw error;
      const categories = new Map(this.state.categories.map((category) => [category.id, category]));
      return (data as PublicEventRow[]).map((row) => ({
        event: toPublicEvent(row, categories),
        distanceKm: Math.round(Number(row.distance_m) / 100) / 10,
      }));
    });
  }

  async findEventDuplicates(input: {
    lat: number; lng: number; title: string; startsAt: string; excludeId?: string;
  }, signal: AbortSignal): Promise<ApiResponse<EventDuplicate[]>> {
    return this.run(async () => {
      this.requireRole('user');
      const { data, error } = await supabase.rpc('find_event_duplicates', {
        p_lat: input.lat,
        p_lng: input.lng,
        p_starts_at: input.startsAt,
        p_title: input.title,
        p_exclude_id: input.excludeId,
      }).abortSignal(signal);
      if (error) throw error;
      return data as EventDuplicate[];
    });
  }

  private async uploadPoster(file: File, userId: string): Promise<string> {
    const issue = posterIssue(file);
    if (issue === 'type') throw new AppError(415, 'INVALID_FILE', 'Допустимы только JPG, PNG и WebP');
    if (issue === 'size') throw new AppError(413, 'INVALID_FILE', 'Размер файла не должен превышать 5 МБ');

    const extension = file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/png' ? 'png' : 'webp';
    const path = userId + '/' + crypto.randomUUID() + '.' + extension;
    const bucket = supabase.storage.from('posters');
    const { error } = await bucket.upload(path, file, { contentType: file.type });
    if (error) throw error;
    return bucket.getPublicUrl(path).data.publicUrl;
  }

  private async removeOwnPoster(url: string | null | undefined, userId: string): Promise<boolean> {
    if (!url) return true;
    const bucket = supabase.storage.from('posters');
    const prefix = bucket.getPublicUrl('').data.publicUrl + userId + '/';
    if (!url.startsWith(prefix)) return true;
    const filename = url.slice(prefix.length);
    if (!/^[\w.-]+\.(?:jpe?g|png|webp)$/i.test(filename)) return true;

    const { error, data } = await bucket.remove([userId + '/' + filename]);
    return !error && Boolean(data?.length);
  }

  async setAttendance(eventId: string, attending: boolean): Promise<ApiResponse<{ attending: boolean; attendees_count: number }>> {
    return this.run(async () => {
      this.requireRole('user');
      const { data, error } = await supabase.rpc('set_event_attendance', {
        p_event_id: eventId, p_attending: attending,
      }).single<{ attending: boolean; attendees_count: number }>();
      if (error) throw error;
      await this.refresh();
      return { attending: data.attending, attendees_count: Number(data.attendees_count) };
    });
  }

  async toggleFavorite(eventId: string): Promise<ApiResponse<{ favorited: boolean }>> {
    return this.run(async () => {
      const user = this.requireRole('user');
      const existing = this.state.favorites.some((item) => item.event_id === eventId);
      const table = supabase.from('favorites');
      const change = existing
        ? await table.delete().eq('event_id', eventId).eq('user_id', user.id)
        : await table.insert({ user_id: user.id, event_id: eventId });
      if (change.error) throw change.error;
      await this.refresh();
      return { favorited: !existing };
    });
  }

  async toggleSubscription(targetType: 'category' | 'author', targetId: string): Promise<ApiResponse<{ subscribed: boolean }>> {
    return this.run(async () => {
      const user = this.requireRole('user');
      const existing = this.state.subscriptions.find((item) => item.target_type === targetType && item.target_id === targetId);
      const table = supabase.from('subscriptions');
      const change = existing
        ? await table.delete().eq('id', existing.id).eq('user_id', user.id)
        : await table.insert({
          user_id: user.id,
          type: targetType,
          category_id: targetType === 'category' ? targetId : null,
          author_id: targetType === 'author' ? targetId : null,
        });
      if (change.error) throw change.error;
      await this.refresh();
      return { subscribed: !existing };
    });
  }

  async submitReport(eventId: string, reason: ReportReason, comment = ''): Promise<ApiResponse<Report>> {
    return this.run(async () => {
      const user = this.requireRole('user');
      const detail = comment.trim();
      if ([...detail].length > REPORT_COMMENT_LIMIT) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Комментарий не должен превышать 1000 символов');
      }
      const { data, error } = await supabase.from('reports')
        .insert({ event_id: eventId, reporter_id: user.id, reason, comment: detail || null }).select('*').single();
      if (error?.code === '23505') throw new AppError(409, 'DUPLICATE_ENTRY', 'Жалоба уже отправлена');
      if (error) throw error;
      return data as Report;
    });
  }

  async saveEventDraft(input: EventDraftInput, submitImmediately = false): Promise<ApiResponse<SavedEvent>> {
    return this.run(async () => {
      const user = this.requireRole('user');
      assertValidDraft(input);
      const existing = input.id ? this.state.events.find((item) => item.id === input.id && item.author_id === user.id) : undefined;
      if (input.id && !existing) throw new AppError(403, 'FORBIDDEN', 'Недостаточно прав');
      if (existing?.updated_at && input.expected_updated_at !== existing.updated_at) {
        throw new AppError(409, 'CONCURRENCY_CONFLICT', 'Карточка уже изменена. Откройте её заново');
      }
      const uploaded = input.poster_file ? await this.uploadPoster(input.poster_file, user.id) : undefined;
      const fields = {
        title: input.title.trim(), description: input.description.trim(), category_id: input.category_id,
        starts_at: input.starts_at, ends_at: input.ends_at, lat: input.lat, lng: input.lng,
        address: input.address.trim(), price: input.price, poster_url: uploaded ?? input.poster_url ?? null,
        external_url: httpsEventLink(input.external_url) ?? null,
      };

      let event: Event;
      try {
        if (existing) {
          const status = existing.status === 'draft' && submitImmediately ? 'pending_moderation' : existing.status;
          event = await this.updateMyEvent(existing.id, existing.status, { ...fields, status }, input.expected_updated_at);
        } else {
          const id = input.creation_id ?? crypto.randomUUID();
          const { data, error } = await supabase.from('events').insert({
            ...fields, id, author_id: user.id, status: submitImmediately ? 'pending_moderation' : 'draft',
          }).select('*').single();
          if (error && error.code === '23505') {
            const saved = await supabase.from('events').select('*').eq('id', id).eq('author_id', user.id).maybeSingle();
            if (!saved.data) throw error;
            event = toEvent(saved.data as EventRow);
          } else {
            if (error) throw error;
            event = toEvent(data as EventRow);
          }
        }
      } catch (error) {
        await this.removeOwnPoster(uploaded, user.id);
        throw error;
      }

      const cleanup = new Set([existing?.poster_url, uploaded]);
      cleanup.delete(event.poster_url);
      const outcomes = await Promise.all([...cleanup].map((url) => this.removeOwnPoster(url, user.id)));
      if (!existing) await this.refresh();
      return { event, posterCleanupFailed: outcomes.includes(false) };
    });
  }

  private async updateMyEvent(
    eventId: string, expected: EventStatus, patch: Partial<EventRow>, version?: string,
  ): Promise<Event> {
    const user = this.requireRole('user');
    const existing = this.state.events.find((item) => item.id === eventId);
    if (!existing || existing.author_id !== user.id) throw new AppError(403, 'FORBIDDEN', 'Недостаточно прав');
    if (existing.status !== expected) throw new AppError(409, 'CONCURRENCY_CONFLICT', 'Статус события изменился');
    const request = supabase.from('events').update(patch)
      .eq('id', eventId).eq('author_id', user.id).eq('status', expected);
    const expectedVersion = version ?? existing.updated_at;
    if (expectedVersion) request.eq('updated_at', expectedVersion);
    const { data, error } = await request.select('*').maybeSingle();
    if (error) throw error;
    if (!data) throw new AppError(409, 'CONCURRENCY_CONFLICT', 'Карточка уже изменена. Откройте её заново');
    await this.refresh();
    return toEvent(data as EventRow);
  }

  async submitDraftToModeration(eventId: string) {
    return this.run(() => this.updateMyEvent(eventId, 'draft', { status: 'pending_moderation' }));
  }

  async returnRejectedToDraft(eventId: string) {
    return this.run(() => this.updateMyEvent(eventId, 'rejected', { status: 'draft' }));
  }

  async cancelMyEvent(eventId: string) {
    return this.run(() => this.updateMyEvent(eventId, 'published', { status: 'cancelled' }));
  }

  getModerationQueue(): ApiResponse<Event[]> {
    try {
      this.requireRole('moderator');
      return { data: this.state.events.filter((event) => event.status === 'pending_moderation'), error: null };
    } catch (err) {
      return { data: null, error: toApiError(err) };
    }
  }

  async editEventAsModerator(
    eventId: string,
    patch: Partial<Pick<Event, 'title' | 'address' | 'price' | 'category_id' | 'starts_at' | 'ends_at'>>
  ): Promise<ApiResponse<Event>> {
    return this.run(async () => {
      this.requireRole('moderator');
      const { data, error } = await supabase.from('events').update(patch).eq('id', eventId).select('*').maybeSingle();
      if (error) throw error;
      if (!data) throw new AppError(403, 'FORBIDDEN', 'Недостаточно прав');
      await this.refresh();
      return toEvent(data as EventRow);
    });
  }

  async moderateEvent(eventId: string, action: 'approved' | 'rejected', reason?: string): Promise<ApiResponse<Event>> {
    return this.run(async () => {
      this.requireRole('moderator');
      const { data, error } = await supabase.rpc('moderate_event', {
        p_event_id: eventId, p_decision: action, p_reason: reason ?? null,
      });
      if (error?.code === 'PT409') await this.refresh();
      if (error) throw error;
      await this.refresh();
      return toEvent(data as EventRow);
    });
  }

  async resolveReport(reportId: string, resolution: 'resolved' | 'dismissed', reason?: string): Promise<ApiResponse<Report>> {
    return this.run(async () => {
      this.requireRole('moderator');
      const { data, error } = await supabase.rpc('resolve_event_report', {
        p_report_id: reportId, p_resolution: resolution, p_reason: reason ?? null,
      });
      if (error?.code === 'PT409') await this.refresh();
      if (error) throw error;
      await this.refresh();
      return data as Report;
    });
  }

  getAdminData(): ApiResponse<{ sources: Source[]; categories: Category[]; admin: User }> {
    try {
      const admin = this.requireRole('admin');
      return { data: { sources: this.state.sources, categories: this.state.categories, admin }, error: null };
    } catch (err) {
      return { data: null, error: toApiError(err) };
    }
  }

  async getAdminUsers(search: string, page: number, signal: AbortSignal) {
    return this.run(async () => {
      this.requireRole('admin');
      const term = search.trim().slice(0, 100);
      const request = supabase.from('users').select(USER_FIELDS, { count: 'exact' });
      if (/^[0-9]+$/.test(term)) request.or('name.ilike.%' + term + '%,telegram_id.ilike.%' + term + '%');
      else if (term) request.ilike('name', '%' + term.replace(/[\\%_]/g, '\\$&') + '%');
      const from = page * ADMIN_PAGE_SIZE;
      const { data, count, error } = await request.order('name').order('id').range(from, from + ADMIN_PAGE_SIZE - 1).abortSignal(signal);
      if (error) throw error;
      return { users: (data as UserRow[]).map(withInitials), total: count ?? 0 };
    });
  }

  async getAdminOverview(signal: AbortSignal): Promise<ApiResponse<AdminOverview>> {
    return this.run(async () => {
      this.requireRole('admin');
      const { data, error } = await supabase.rpc('get_admin_overview').abortSignal(signal);
      if (error) throw error;
      return data as AdminOverview;
    });
  }

  async getAuditLog(page: number, signal: AbortSignal) {
    return this.run(async () => {
      this.requireRole('admin');
      const from = page * ADMIN_PAGE_SIZE;
      const { data, error } = await supabase.from('audit_logs')
        .select('id, actor_id, action, target_id, details, created_at, actor:users!actor_id(name)')
        .order('created_at', { ascending: false }).order('id', { ascending: false })
        .range(from, from + ADMIN_PAGE_SIZE).abortSignal(signal);
      if (error) throw error;
      return { entries: data.slice(0, ADMIN_PAGE_SIZE) as unknown as AuditEntry[], hasMore: data.length > ADMIN_PAGE_SIZE };
    });
  }

  async toggleSourceActive(sourceId: string): Promise<ApiResponse<Source>> {
    return this.run(async () => {
      this.requireRole('admin');
      const source = this.state.sources.find((item) => item.id === sourceId);
      if (!source) throw new AppError(404, 'NOT_FOUND', 'Источник не найден');
      const { data, error } = await supabase.from('sources')
        .update({ is_active: !source.is_active }).eq('id', sourceId).select('*').maybeSingle();
      if (error) throw error;
      if (!data) throw new AppError(403, 'FORBIDDEN', 'Недостаточно прав');
      await this.refresh();
      return data as Source;
    });
  }

  async saveCategory(payload: CategoryInput, id?: string): Promise<ApiResponse<Category>> {
    return this.run(async () => {
      this.requireRole('admin');
      const nameRu = payload.name_ru.trim();
      const nameKz = payload.name_kz.trim();
      if (!nameRu || !nameKz) throw new AppError(400, 'VALIDATION_FAILED', 'Введите название категории на двух языках');
      const { sort_order, is_active } = payload;
      const icon = payload.icon.trim();
      if ([...icon].length > 16 || !Number.isInteger(sort_order) || sort_order < 0 || sort_order > 1_000_000) {
        throw new AppError(400, 'VALIDATION_FAILED', 'Проверьте иконку и порядок категории');
      }
      const fields = { name_ru: nameRu, name_kz: nameKz, icon: icon || null, sort_order, is_active };
      const table = supabase.from('categories');
      const request = id ? table.update(fields).eq('id', id) : table.insert({ ...fields, slug: 'cat-' + crypto.randomUUID() });
      const { data, error } = await request.select(CATEGORY_FIELDS).maybeSingle();
      if (error) throw error;
      if (!data) throw new AppError(404, 'NOT_FOUND', 'Категория не найдена');
      await this.refresh();
      return toCategory(data as CategoryRow);
    });
  }

  async updateUserRole(userId: string, role: UserRole) {
    return this.updateUser(userId, { role });
  }

  async setUserBlocked(userId: string, blocked: boolean) {
    return this.updateUser(userId, { is_blocked: blocked });
  }

  private async updateUser(userId: string, patch: Partial<Pick<User, 'role' | 'is_blocked'>>): Promise<ApiResponse<User>> {
    return this.run(async () => {
      const admin = this.requireRole('admin');
      if (userId === admin.id) throw new AppError(403, 'FORBIDDEN', 'Нельзя изменить собственную роль или блокировку');
      const { data, error } = await supabase.from('users').update(patch)
        .eq('id', userId).select(USER_FIELDS).maybeSingle();
      if (error) throw error;
      if (!data) throw new AppError(403, 'FORBIDDEN', 'Недостаточно прав');
      await this.refresh();
      return withInitials(data as UserRow);
    });
  }

  async markNotificationsRead(): Promise<void> {
    const user = this.state.currentUser;
    if (!user) return;
    await supabase.from('notifications').update({ read_at: new Date().toISOString() })
      .eq('user_id', user.id).is('read_at', null);
    await this.refresh();
  }
}

export const apiClient = new SupabaseApiClient();
