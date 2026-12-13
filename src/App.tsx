import { Bookmark, CalendarDays, Map as MapIcon, MapPin, Plus, Settings2, ShieldCheck, UserRound } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  ApiResponse,
  AppScreen,
  Event,
  EventDraftInput,
  EventFilters,
  GeoPoint,
  MapViewport,
  PendingAuthAction,
  PublicEvent,
  ReportSubmissionResult,
  ReportReason,
  TimelineFilter,
  UserRole,
  User,
} from './types/database';
import { Lang, TRANSLATIONS } from './i18n/translations';
import { apiErrorText } from './i18n/apiErrors';
import { apiClient, DatabaseState } from './services/apiClient';
import {
  formatAlmatyTime,
} from './utils/time';
import { EventPreview } from './components/EventPreview';
import { EventListCard, ListScreen } from './components/ListScreen';
import { FilterSheet } from './components/FilterSheet';
import { NearbyNowSheet } from './components/NearbyNowSheet';
import { TelegramAuthModal, telegramAuthErrorText } from './components/TelegramAuthModal';
import { MySavedScreen } from './components/MySavedScreen';
import { AuthorProfileScreen } from './components/AuthorProfileScreen';
import { MyEventsScreen } from './components/MyEventsScreen';
import { ProfileScreen } from './components/ProfileScreen';
import { CatalogNotice, EmptyFilterState, SystemStatesScreen } from './components/SystemStates';
import { OfflineIndicator, PWAInstallButton } from './components/PWAComponents';
import { useAppViewport } from './hooks/useAppViewport';
import { usePublicCatalog } from './hooks/usePublicCatalog';
import { requestUserPosition } from './utils/location';
import { linkedEventId } from './utils/eventCard';

const AstanaLeafletMap = lazy(() => import('./components/AstanaLeafletMap').then((module) => ({ default: module.AstanaLeafletMap })));
const MapScreen = lazy(() => import('./components/MapScreen').then((module) => ({ default: module.MapScreen })));
const EventDetailScreen = lazy(() => import('./components/EventDetailScreen').then((module) => ({ default: module.EventDetailScreen })));
const CreateEventScreen = lazy(() => import('./components/CreateEventScreen').then((module) => ({ default: module.CreateEventScreen })));
const ModerationScreen = lazy(() => import('./components/ModerationScreen').then((module) => ({ default: module.ModerationScreen })));
const AdminScreen = lazy(() => import('./components/AdminScreen').then((module) => ({ default: module.AdminScreen })));

const DESKTOP_WIDTH = '(min-width: 1024px)';

const DEFAULT_FILTERS: EventFilters = {
  timeline: 'today',
  categoryIds: [],
  price: 'all',
  radiusKm: 0,
  search: '',
  sort: 'time',
};

const SCREEN_ROLES: Partial<Record<AppScreen, UserRole>> = {
  create_event: 'user',
  my_events: 'user',
  my_saved: 'user',
  moderation: 'moderator',
  admin: 'admin',
};

type AttendanceAction = Extract<PendingAuthAction, { type: 'attend' }>;

interface AttendanceChange {
  userId: string;
  attending: boolean;
  count?: number;
}

export default function App() {
  useAppViewport();
  const [db, setDb] = useState<DatabaseState>(() => apiClient.getSnapshot());
  const [lang, setLang] = useState<Lang>('ru');
  useEffect(() => {
    document.documentElement.lang = lang === 'kz' ? 'kk' : 'ru';
  }, [lang]);
  const [screen, setScreen] = useState<AppScreen>(() => linkedEventId() ? 'event_detail' : 'map');
  const [isDesktop, setIsDesktop] = useState(() => window.matchMedia(DESKTOP_WIDTH).matches);
  const [prevScreen, setPrevScreen] = useState<AppScreen>('map');
  const [filters, setFilters] = useState<EventFilters>(DEFAULT_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [showNearbyNow, setShowNearbyNow] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingAuthAction | null>(null);
  const [miniAppAuth, setMiniAppAuth] = useState<{ loading: boolean; result?: ApiResponse<User> }>();
  const miniAppAuthInFlight = useRef(false);

  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [activeEventId, setActiveEventId] = useState(linkedEventId);
  const [activeAuthorId, setActiveAuthorId] = useState<string | null>(null);
  const [editingEvent, setEditingEvent] = useState<Event | null>(null);
  const [userPosition, setUserPosition] = useState<GeoPoint | null>(null);
  const [focusPosition, setFocusPosition] = useState<GeoPoint | null>(null);
  const [locating, setLocating] = useState(false);
  const [viewport, setViewport] = useState<MapViewport>();
  const [focusedEvent, setFocusedEvent] = useState<PublicEvent | null>(null);
  const [detailState, setDetailState] = useState<'loading' | 'missing' | 'error'>('loading');
  const [authorEvents, setAuthorEvents] = useState<PublicEvent[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [clockTick, setClockTick] = useState(() => formatAlmatyTime(new Date()));
  const [attendanceChanges, setAttendanceChanges] = useState<Record<string, AttendanceChange>>({});
  const attendanceInFlight = useRef(new Set<string>());

  useEffect(() => {
    const viewport = window.matchMedia(DESKTOP_WIDTH);
    const update = () => setIsDesktop(viewport.matches);
    viewport.addEventListener('change', update);
    update();
    return () => viewport.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const unsub = apiClient.subscribe(() => {
      setDb({ ...apiClient.getSnapshot() });
    });
    void apiClient.refresh();
    const timer = setInterval(() => {
      setClockTick(formatAlmatyTime(new Date()));
      void apiClient.refresh();
    }, 30000);
    return () => {
      unsub();
      clearInterval(timer);
    };
  }, []);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2800);
  };

  const currentUser = db.currentUser;
  const currentRole: UserRole = currentUser ? currentUser.role : 'guest';
  const t = TRANSLATIONS[lang];

  const catalog = usePublicCatalog(viewport?.bounds, filters, userPosition, db.catalogVersion);
  const filteredEvents = catalog.events;
  const catalogCategories = db.categories.length
    ? db.categories
    : [...new Map(filteredEvents.map((event) => [event.category.id, event.category])).values()];
  const updateViewport = useCallback((next: MapViewport) => {
    setViewport((previous) => previous?.zoom === next.zoom
      && previous.bounds.every((value, i) => Math.abs(value - next.bounds[i]) < 0.00001)
      ? previous : next);
    setFocusPosition((position) => position && position.every((value, i) => Math.abs(value - next.center[i]) < 0.0001)
      ? null : position);
  }, []);

  useEffect(() => {
    if (!activeEventId || screen !== 'event_detail') return;
    const controller = new AbortController();
    void apiClient.searchPublicEvents({ eventId: activeEventId, signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return;
      if (result.data) {
        setFocusedEvent(result.data[0] ?? null);
        setDetailState('missing');
      } else {
        setDetailState('error');
      }
    });
    return () => controller.abort();
  }, [activeEventId, screen, db.catalogVersion]);

  useEffect(() => {
    if (!activeAuthorId || screen !== 'author_profile') return;
    const controller = new AbortController();
    void apiClient.searchPublicEvents({ authorId: activeAuthorId, signal: controller.signal }).then((result) => {
      if (!controller.signal.aborted && result.data) setAuthorEvents(result.data);
    });
    return () => controller.abort();
  }, [activeAuthorId, screen]);

  const locateUser = async () => {
    setLocating(true);
    const position = await requestUserPosition();
    setLocating(false);
    if (position) {
      setUserPosition(position);
      setFocusPosition(position);
    } else {
      notify(t.map.noLocationDesc);
    }
  };

  const navigate = (next: AppScreen) => {
    if (screen === 'event_detail' && next !== 'event_detail' && linkedEventId()) {
      const location = new URL(window.location.href);
      location.searchParams.delete('event');
      window.history.replaceState(window.history.state, '', location);
    }
    setPrevScreen(screen);
    setScreen(next);
  };


  const requireAuthThen = (action: PendingAuthAction, fn: () => void) => {
    if (!currentUser) {
      setPendingAction(action);
      setShowAuthModal(true);
      return;
    }
    const requiredRole = action.type === 'navigate' ? SCREEN_ROLES[action.screen] : 'user';
    if (currentUser.is_blocked || (requiredRole && currentUser.role !== requiredRole)) {
      notify(currentUser.is_blocked ? t.admin.blocked : t.states.forbiddenTitle);
      return;
    }
    fn();
  };

  const openCreate = () => requireAuthThen({ type: 'create_event' }, () => {
    setEditingEvent(null);
    navigate('create_event');
  });

  const setEventAttendance = async (action: AttendanceAction, user: User) => {
    const { eventId, attending } = action;
    if (attendanceInFlight.current.has(eventId)) return;
    const snapshot = apiClient.getSnapshot();
    const wasAttending = snapshot.attendances.some((mark) => mark.event_id === eventId && mark.user_id === user.id);
    const event = focusedEvent?.id === eventId ? focusedEvent : snapshot.events.find((item) => item.id === eventId);
    const count = event ? Math.max(0, event.attendees_count + Number(attending) - Number(wasAttending)) : undefined;
    attendanceInFlight.current.add(eventId);
    setAttendanceChanges((changes) => ({ ...changes, [eventId]: { userId: user.id, attending, count } }));
    try {
      const result = await apiClient.setAttendance(eventId, attending);
      if (result.error?.status === 401) {
        setPendingAction(action);
        setShowAuthModal(true);
      } else if (result.error) {
        notify(apiErrorText(result.error, lang));
      } else if (result.data) {
        const confirmed = result.data;
        setFocusedEvent((previous) => previous?.id === eventId
          ? { ...previous, attendees_count: confirmed.attendees_count } : previous);
      }
    } finally {
      attendanceInFlight.current.delete(eventId);
      setAttendanceChanges((changes) => {
        const next = { ...changes };
        delete next[eventId];
        return next;
      });
    }
  };

  const handleAuthSuccess = async (user: User) => {
    setShowAuthModal(false);
    const act = pendingAction;
    setPendingAction(null);
    if (!act) return;

    const requiredRole = act.type === 'navigate' ? SCREEN_ROLES[act.screen] : 'user';
    if (user.is_blocked || (requiredRole && user.role !== requiredRole)) {
      const message = t.states.forbiddenTitle;
      if (act.type === 'report') act.complete({ ok: false, errorMessage: message });
      else notify(message);
      return;
    }

    if (act.type === 'attend') {
      await setEventAttendance(act, user);
    } else if (act.type === 'favorite') {
      const res = await apiClient.toggleFavorite(act.eventId);
      notify(res.error ? apiErrorText(res.error, lang) : res.data?.favorited ? t.detail.inFavorites : t.detail.toFavorites);
    } else if (act.type === 'subscribe') {
      const res = await apiClient.toggleSubscription(act.targetType, act.targetId);
      notify(res.error ? apiErrorText(res.error, lang) : res.data?.subscribed ? t.mySaved.subscribed : t.mySaved.unsubscribe);
    } else if (act.type === 'report') {
      const res = await apiClient.submitReport(act.eventId, act.reason, act.comment);
      act.complete({ ok: !res.error, duplicate: res.error?.code === 'DUPLICATE_ENTRY', errorMessage: res.error ? apiErrorText(res.error, lang) : undefined });
    } else if (act.type === 'create_event') {
      setEditingEvent(null);
      navigate('create_event');
    } else if (act.type === 'navigate') {
      navigate(act.screen);
    }
  };

  const authenticateMiniApp = useCallback(async () => {
    const initData = window.Telegram?.WebApp?.initData;
    if (!initData || miniAppAuthInFlight.current) return;
    miniAppAuthInFlight.current = true;
    setMiniAppAuth({ loading: true });
    const result = await apiClient.authTelegram({ initData });
    miniAppAuthInFlight.current = false;
    setMiniAppAuth({ loading: false, result });
  }, []);

  useEffect(() => {
    const script = document.getElementById('telegram-web-app-sdk');
    const onReady = () => {
      const miniApp = window.Telegram?.WebApp;
      if (!miniApp?.initData) return;
      script?.removeEventListener('load', onReady);
      miniApp.ready?.();
      void authenticateMiniApp();
    };
    script?.addEventListener('load', onReady, { once: true });
    onReady();
    return () => script?.removeEventListener('load', onReady);
  }, [authenticateMiniApp]);

  const handleMiniAppAuth = useEffectEvent((result: ApiResponse<User>) => {
    if (result.data) void handleAuthSuccess(result.data);
    else if (result.error && !showAuthModal && !currentUser) notify(telegramAuthErrorText(result.error, lang, true));
  });

  useEffect(() => {
    if (miniAppAuth?.result) handleMiniAppAuth(miniAppAuth.result);
  }, [miniAppAuth]);

  const handleOpenEvent = (eventId: string) => {
    setFocusedEvent(filteredEvents.find((event) => event.id === eventId)
      ?? authorEvents.find((event) => event.id === eventId) ?? null);
    setDetailState('loading');
    setActiveEventId(eventId);
    navigate('event_detail');
  };

  const handleOpenAuthor = (authorId: string) => {
    setAuthorEvents(filteredEvents.filter((event) => event.author_id === authorId));
    setActiveAuthorId(authorId);
    navigate('author_profile');
  };

  const handleToggleAttend = (eventId: string, attending: boolean) => {
    const action: AttendanceAction = { type: 'attend', eventId, attending };
    requireAuthThen(action, () => {
      if (currentUser) void setEventAttendance(action, currentUser);
    });
  };

  const handleToggleFavorite = (eventId: string) => {
    const action = { type: 'favorite', eventId } as const;
    requireAuthThen(action, async () => {
      const res = await apiClient.toggleFavorite(eventId);
      if (res.error?.status === 401) {
        setPendingAction(action);
        setShowAuthModal(true);
      } else if (res.error) notify(apiErrorText(res.error, lang));
    });
  };

  const handleToggleSubscribe = (targetType: 'category' | 'author', targetId: string) => {
    const action = { type: 'subscribe', targetType, targetId } as const;
    requireAuthThen(action, async () => {
      const res = await apiClient.toggleSubscription(targetType, targetId);
      if (res.error?.status === 401) {
        setPendingAction(action);
        setShowAuthModal(true);
      } else if (res.error) notify(apiErrorText(res.error, lang));
    });
  };

  const handleSubmitReport = async (
    eventId: string,
    reason: ReportReason,
    comment = '',
  ): Promise<ReportSubmissionResult> => {
    if (currentUser) {
      const res = await apiClient.submitReport(eventId, reason, comment);
      if (res.error?.status !== 401) {
        return { ok: !res.error, duplicate: res.error?.code === 'DUPLICATE_ENTRY', errorMessage: res.error ? apiErrorText(res.error, lang) : undefined };
      }
    }
    return new Promise((complete) => {
      setPendingAction({ type: 'report', eventId, reason, comment, complete });
      setShowAuthModal(true);
    });
  };

  const handleSaveEvent = async (
    input: EventDraftInput,
    submitImmediately: boolean
  ): Promise<{ ok: boolean; error?: string }> => {
    const res = await apiClient.saveEventDraft(input, submitImmediately);
    if (res.error || !res.data) {
      return {
        ok: false,
        error: res.error ? apiErrorText(res.error, lang) : undefined,
      };
    }
    setEditingEvent(null);
    navigate('my_events');
    notify(
      res.data.posterCleanupFailed ? t.create.posterCleanupError
        : res.data.event.status === 'pending_moderation' ? lang === 'kz'
          ? 'Оқиға модерацияға жіберілді'
          : 'Отправлено на модерацию'
        : res.data.event.status === 'published' ? t.create.changesSaved
        : lang === 'kz'
        ? 'Жоба сақталды'
        : 'Сохранено в черновик'
    );
    return { ok: true };
  };

  const activePublicEvent = focusedEvent?.id === activeEventId ? focusedEvent : null;
  const activeEvent = activePublicEvent ?? (prevScreen === 'my_saved' || prevScreen === 'profile'
    ? db.events.find((event) => event.id === activeEventId) : undefined);
  const activeAttendanceChange = activeEventId && attendanceChanges[activeEventId]?.userId === currentUser?.id
    ? attendanceChanges[activeEventId] : undefined;
  const activeAuthor = activeAuthorId
    ? authorEvents[0]?.author ?? (activePublicEvent?.author.id === activeAuthorId ? activePublicEvent.author : undefined)
      ?? db.publicAuthors.find((author) => author.id === activeAuthorId)
    : null;

  const userFavorites = currentUser
    ? db.favorites.filter((f) => f.user_id === currentUser.id).map((f) => f.event_id)
    : [];
  const userAttendances = currentUser
    ? db.attendances.filter((a) => a.user_id === currentUser.id).map((a) => a.event_id)
    : [];
  const userSubscriptions = currentUser
    ? db.subscriptions.filter((s) => s.user_id === currentUser.id)
    : [];
  const userNotifications = currentUser
    ? db.notifications.filter((n) => n.user_id === currentUser.id)
    : [];
  const unreadNotifsCount = userNotifications.filter((n) => !n.is_read).length;

  const myEvents = currentUser ? db.events.filter((e) => e.author_id === currentUser.id) : [];

  const contextEventForAuth = activeEvent?.title;

  const showMobileBottomNav = [
    'map',
    'list',
    'my_saved',
    'my_events',
    'moderation',
    'admin',
    'profile',
    'system_states',
  ].includes(screen);


  const activeFiltersCount =
    filters.categoryIds.length +
    (filters.price !== 'all' || filters.minPrice !== undefined || filters.maxPrice !== undefined ? 1 : 0) +
    (filters.radiusKm ? 1 : 0) +
    (filters.search.trim() ? 1 : 0);

  const highlightedEvent = filteredEvents.find((event) => event.id === selectedPinId);
  const showPersonalNav = currentRole === 'user' || currentRole === 'guest';
  const pendingModCount = db.events.filter((e) => e.status === 'pending_moderation').length;

  return (
    <div className="app-shell w-full flex flex-col overflow-hidden">
      <header className="app-screen-header hidden lg:flex h-16 flex-none px-4 xl:px-6 items-center justify-between gap-3 z-30 overflow-x-auto no-sb">
        <button
          onClick={() => navigate('map')}
          className="flex items-center gap-2.5 cursor-pointer shrink-0"
        >
          <div className="brand-mark"><MapPin size={23} /></div>
          <div className="text-left">
            <div className="font-bold text-slate-900 leading-none text-base">{t.appName}</div>
            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums hidden xl:block">
              {t.city} · {clockTick} ({t.timezone})
            </div>
          </div>
        </button>

        <nav className="desktop-nav flex items-center gap-1.5 text-sm font-semibold shrink-0">
          <button className="tap" aria-current={screen === 'map' || screen === 'list' ? 'page' : undefined} onClick={() => navigate('map')}>
            <MapIcon size={17} /> {lang === 'kz' ? 'Карта және афиша' : 'Карта и афиша'}
          </button>
          {showPersonalNav && (
            <>
              <button className="tap" aria-current={screen === 'my_saved' ? 'page' : undefined}
                onClick={() => requireAuthThen({ type: 'navigate', screen: 'my_saved' }, () => navigate('my_saved'))}>
                <Bookmark size={17} /> {t.mySaved.title}
              </button>
              <button className="tap" aria-current={screen === 'my_events' ? 'page' : undefined}
                onClick={() => requireAuthThen({ type: 'navigate', screen: 'my_events' }, () => navigate('my_events'))}>
                <CalendarDays size={17} /> {t.myEvents.title}
              </button>
            </>
          )}
          {currentRole === 'moderator' && (
            <button className="tap" aria-current={screen === 'moderation' ? 'page' : undefined} onClick={() => navigate('moderation')}>
              <ShieldCheck size={17} /> {t.moderation.title}
              {pendingModCount > 0 && <span className="event-badge event-badge-category">{pendingModCount}</span>}
            </button>
          )}
          {currentRole === 'admin' && (
            <button className="tap" aria-current={screen === 'admin' ? 'page' : undefined} onClick={() => navigate('admin')}>
              <Settings2 size={17} /> {t.admin.title}
            </button>
          )}
        </nav>
        <div className="flex items-center gap-2 shrink-0">
          {showPersonalNav && <button type="button" onClick={openCreate} className="app-solid-button">
            <Plus size={17} /> {lang === 'kz' ? 'Оқиға қосу' : 'Создать событие'}
          </button>}
          <div className="segmented-control">
            {(['ru', 'kz'] as const).map(code => (
              <button type="button" key={code} className="tap" aria-pressed={lang === code} onClick={() => setLang(code)}>
                {code.toUpperCase()}
              </button>
            ))}
          </div>
          <PWAInstallButton lang={lang} />
          <button type="button" onClick={() => navigate('profile')} className="tap map-profile" aria-label={t.nav.profile}>
            {currentUser ? currentUser.avatar_initials : <UserRound size={18} />}
            {unreadNotifsCount > 0 && <span className="notification-dot" aria-hidden="true" />}
          </button>
        </div>
      </header>

      <OfflineIndicator lang={lang} hasCachedEvents={filteredEvents.length > 0} />

      <div className="flex-1 flex flex-col overflow-hidden relative w-full">
        <Suspense fallback={<div role="status" className="flex-1 grid place-items-center text-sm text-slate-600">{t.admin.loading}</div>}>
        {isDesktop && (screen === 'map' || screen === 'list') && (
          <div className="hidden lg:flex flex-1 overflow-hidden w-full">
            <aside className="w-[440px] xl:w-[480px] flex-none bg-[#F8FAFC] border-r border-slate-200 flex flex-col overflow-hidden">
              <div className="bg-white px-5 pt-4 pb-3 border-b border-slate-200 flex-none space-y-3">
                <div className="flex gap-2">
                  <label className="flex-1 flex items-center gap-2 h-11 px-3.5 rounded-2xl bg-[#F8FAFC] border border-slate-200 text-sm focus-within:border-indigo-500">
                    <span>🔍</span>
                    <input
                      value={filters.search}
                      maxLength={150}
                      onChange={(e) => setFilters({ ...filters, search: e.target.value })}
                      placeholder={t.list.searchPlaceholder}
                      className="bg-transparent outline-none w-full text-slate-900 placeholder-slate-400"
                    />
                    {filters.search && (
                      <button
                        onClick={() => setFilters({ ...filters, search: '' })}
                        className="text-slate-400 text-xs font-bold cursor-pointer"
                      >
                        ✕
                      </button>
                    )}
                  </label>

                  <button
                    onClick={() => setShowFilters(true)}
                    aria-label={t.map.filtersBtn}
                    className="h-11 px-3.5 rounded-2xl bg-white border border-slate-200 font-semibold text-slate-700 text-xs flex items-center gap-1.5 hover:bg-slate-50 cursor-pointer shrink-0"
                  >
                    <span>⚙</span>
                    <span>{t.map.filtersBtn}</span>
                    {activeFiltersCount > 0 && (
                      <span className="bg-indigo-600 text-white text-[10px] rounded-full px-1.5 py-0.5">
                        {activeFiltersCount}
                      </span>
                    )}
                  </button>
                </div>

                <div className="flex gap-2">
                  <button className="tap flex-1 rounded-xl bg-slate-100 text-sm font-semibold" aria-pressed={screen === 'map'} onClick={() => navigate('map')}>
                    {t.nav.map}
                  </button>
                  <button className="tap flex-1 rounded-xl bg-slate-100 text-sm font-semibold" aria-pressed={screen === 'list'} onClick={() => navigate('list')}>
                    {t.nav.list}
                  </button>
                </div>

                <div className="flex gap-2">
                  {(['today', 'tomorrow', 'weekend'] as TimelineFilter[]).map((key) => {
                    const active = filters.timeline === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setFilters({ ...filters, timeline: active ? 'all' : key })
                        }
                        className={`tap flex-1 rounded-full text-xs font-semibold transition cursor-pointer ${
                          active
                            ? 'bg-indigo-600 text-white shadow-sm'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {t.timeline[key]}
                      </button>
                    );
                  })}
                </div>

                <button
                  onClick={() => setShowNearbyNow(true)}
                  className="w-full h-11 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md shadow-indigo-200 flex items-center justify-center gap-2 cursor-pointer transition"
                >
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                  {t.map.whatNearNow}
                </button>
              </div>

              <div className="flex-1 overflow-y-auto no-sb p-4 space-y-3">
                <CatalogNotice lang={lang} status={catalog.status} retry={catalog.retry} />
                {filteredEvents.length === 0 && (catalog.status === 'ready' || catalog.status === 'cached') && (
                  <EmptyFilterState lang={lang} onReset={() => setFilters(DEFAULT_FILTERS)}
                    onCreate={openCreate} filtered={activeFiltersCount > 0} />
                )}
                {filteredEvents.map(event => (
                  <EventListCard key={event.id} event={event} lang={lang} userPosition={userPosition}
                    selected={highlightedEvent?.id === event.id} onHover={screen === 'map' ? () => setSelectedPinId(event.id) : undefined}
                    onOpen={() => handleOpenEvent(event.id)} />
                ))}
              </div>
            </aside>

            {screen === 'map' && <div className="flex-1 relative h-full bg-[#e8eef3]">
              <AstanaLeafletMap
                mode="main"
                events={filteredEvents}
                categories={catalogCategories}
                selectedEventId={highlightedEvent?.id}
                onSelectEvent={(id) => setSelectedPinId(id)}
                userPosition={userPosition}
                center={viewport?.center}
                zoom={viewport?.zoom}
                focusPosition={focusPosition}
                onViewportChange={updateViewport}
                onLocate={locateUser}
                locating={locating}
                locateLabel={lang === 'kz' ? 'Мен қайдамын?' : 'Где я'}
                zoomInLabel={lang === 'kz' ? 'Үлкейту' : 'Приблизить'}
                zoomOutLabel={lang === 'kz' ? 'Кішірейту' : 'Отдалить'}
                className="w-full h-full"
              />

              {highlightedEvent && (
                <div className="absolute left-5 bottom-6 z-20 w-[380px]">
                  <EventPreview key={highlightedEvent.id} event={highlightedEvent} category={highlightedEvent.category}
                    lang={lang} onOpen={() => handleOpenEvent(highlightedEvent.id)} onClose={() => setSelectedPinId(null)} />
                </div>
              )}
            </div>}
          </div>
        )}

        {!isDesktop && screen === 'map' && (
          <div className="lg:hidden flex-1 flex flex-col overflow-hidden">
            <MapScreen
              lang={lang}
              onChangeLang={setLang}
              events={filteredEvents}
              categories={catalogCategories}
              filters={filters}
              selectedPinId={selectedPinId}
              userPosition={userPosition}
              viewport={viewport}
              focusPosition={focusPosition}
              onViewportChange={updateViewport}
              onLocate={locateUser}
              locating={locating}
              catalogStatus={catalog.status}
              onRetry={catalog.retry}
              unreadNotifications={unreadNotifsCount}
              currentUser={currentUser}
              onSelectPin={(id) => setSelectedPinId(id)}
              onOpenEvent={handleOpenEvent}
              onChangeTimeline={(timeline) => setFilters({ ...filters, timeline })}
              onOpenList={() => navigate('list')}
              onOpenFilters={() => setShowFilters(true)}
              onOpenCreate={openCreate}
              onOpenNearbyNow={() => setShowNearbyNow(true)}
              onOpenProfile={() => navigate('profile')}
              onResetFilters={() => setFilters(DEFAULT_FILTERS)}
            />
          </div>
        )}

        {!isDesktop && screen === 'list' && (
          <div className="lg:hidden flex-1 flex flex-col overflow-hidden">
            <ListScreen
              lang={lang}
              onChangeLang={setLang}
              events={filteredEvents}
              filters={filters}
              userPosition={userPosition}
              catalogStatus={catalog.status}
              onRetry={catalog.retry}
              onChangeSearch={(search) => setFilters({ ...filters, search })}
              onChangeTimeline={(timeline) => setFilters({ ...filters, timeline })}
              onOpenFilters={() => setShowFilters(true)}
              onSelectEvent={handleOpenEvent}
              onBackToMap={() => navigate('map')}
              onResetFilters={() => setFilters(DEFAULT_FILTERS)}
              onCreate={openCreate}
            />
          </div>
        )}

        {screen === 'event_detail' && activeEvent && (
          <EventDetailScreen
            key={activeEvent.id}
            event={activeEvent}
            category={activePublicEvent?.category ?? catalogCategories.find((c) => c.id === activeEvent.category_id)}
            author={activePublicEvent?.author ?? db.publicAuthors.find((u) => u.id === activeEvent.author_id)}
            authorEventsCount={
              filteredEvents.filter(
                (e) => e.author_id === activeEvent.author_id && e.status === 'published'
              ).length
            }
            lang={lang}
            isAttending={activeAttendanceChange?.attending ?? userAttendances.includes(activeEvent.id)}
            attendeesCount={activeAttendanceChange?.count ?? activeEvent.attendees_count}
            attendancePending={!!activeAttendanceChange}
            isFavorited={userFavorites.includes(activeEvent.id)}
            onBack={() => navigate(prevScreen === 'event_detail' ? 'map' : prevScreen)}
            onOpenAuthor={handleOpenAuthor}
            onToggleAttend={(attending) => handleToggleAttend(activeEvent.id, attending)}
            onToggleFavorite={() => handleToggleFavorite(activeEvent.id)}
            onSubmitReport={(reason, comment) => handleSubmitReport(activeEvent.id, reason, comment)}
          />
        )}

        {screen === 'event_detail' && !activeEvent && (
          <div className="mx-auto p-5 text-slate-700" role="status">
            <p>{detailState === 'loading' ? (lang === 'kz' ? 'Оқиға жүктелуде…' : 'Загружаем событие…')
              : detailState === 'missing' ? (lang === 'kz' ? 'Оқиға табылмады' : 'Событие не найдено')
              : (lang === 'kz' ? 'Оқиғаны жүктеу мүмкін болмады' : 'Не удалось загрузить событие')}</p>
            <button className="tap text-indigo-700" onClick={() => navigate('map')}>{t.nav.map}</button>
          </div>
        )}

        {screen === 'create_event' && currentRole === 'user' && !currentUser?.is_blocked && (
          <CreateEventScreen
            key={editingEvent?.id ?? 'new'}
            lang={lang}
            categories={db.categories}
            editingEvent={editingEvent}
            onBack={() => navigate(editingEvent ? 'my_events' : 'map')}
            onSave={handleSaveEvent}
          />
        )}

        {screen === 'my_saved' && currentRole === 'user' && !currentUser?.is_blocked && (
          <MySavedScreen
            lang={lang}
            categories={db.categories}
            events={db.events}
            users={db.publicAuthors}
            favoriteEventIds={userFavorites}
            attendingEventIds={userAttendances}
            subscriptions={userSubscriptions}
            onSelectEvent={handleOpenEvent}
            onOpenAuthor={handleOpenAuthor}
            onToggleFavorite={handleToggleFavorite}
            onToggleSubscription={handleToggleSubscribe}
          />
        )}

        {screen === 'author_profile' && activeAuthor && (
          <AuthorProfileScreen
            author={activeAuthor}
            events={authorEvents}
            categories={catalogCategories}
            lang={lang}
            isSubscribed={userSubscriptions.some(
              (s) => s.target_type === 'author' && s.target_id === activeAuthor.id
            )}
            onBack={() => navigate(activeEventId ? 'event_detail' : 'map')}
            onToggleSubscribe={() => handleToggleSubscribe('author', activeAuthor.id)}
            onSelectEvent={handleOpenEvent}
          />
        )}

        {screen === 'my_events' && currentRole === 'user' && !currentUser?.is_blocked && (
          <MyEventsScreen
            lang={lang}
            events={myEvents}
            categories={catalogCategories}
            onCreateNew={openCreate}
            onEditEvent={(ev) => {
              setEditingEvent(ev);
              navigate('create_event');
            }}
            onReturnToDraft={async (id) => {
              const r = await apiClient.returnRejectedToDraft(id);
              if (r.error) notify(apiErrorText(r.error, lang));
              else notify(lang === 'kz' ? 'Жобаға қайтарылды' : 'Возвращено в черновик');
            }}
            onSubmitForModeration={async (id) => {
              const r = await apiClient.submitDraftToModeration(id);
              if (r.error) notify(apiErrorText(r.error, lang));
              else notify(lang === 'kz' ? 'Модерацияға жіберілді' : 'Отправлено на модерацию');
            }}
            onCancelEvent={async (id) => {
              const r = await apiClient.cancelMyEvent(id);
              if (r.error) notify(apiErrorText(r.error, lang));
              else notify(lang === 'kz' ? 'Оқиға тоқтатылды' : 'Событие отменено');
            }}
            onSelectEvent={handleOpenEvent}
          />
        )}

        {screen === 'moderation' && (
          <ModerationScreen
            lang={lang}
            role={currentRole}
            categories={db.categories}
            events={db.events}
            reports={db.reports}
            onGoHome={() => navigate('map')}
            onBack={() => navigate('profile')}
            onNotify={(msg) => {
              setFilters((f) => ({ ...f, timeline: 'all' }));
              notify(msg);
            }}
          />
        )}

        {screen === 'admin' && (
          <AdminScreen
            lang={lang}
            onGoHome={() => navigate('map')}
            onBack={() => navigate('profile')}
            onNotify={notify}
          />
        )}

        {screen === 'profile' && (
          <ProfileScreen
            lang={lang}
            user={currentUser}
            role={currentRole}
            notifications={userNotifications}
            onNavigate={(sc) => {
              if (SCREEN_ROLES[sc]) {
                requireAuthThen({ type: 'navigate', screen: sc }, () => navigate(sc));
                return;
              }
              navigate(sc);
            }}
            onOpenAuth={() => {
              setPendingAction(null);
              setShowAuthModal(true);
            }}
            onLogout={async () => {
              await apiClient.logout();
              notify(lang === 'kz' ? 'Шықтыңыз' : 'Вы вышли из аккаунта');
            }}
            onDeleteAccount={async () => {
              const result = await apiClient.deleteAccount();
              if (result.error) return apiErrorText(result.error, lang);
              navigate('map');
              notify(lang === 'kz' ? 'Аккаунт жойылды' : 'Аккаунт удалён');
            }}
            onMarkNotificationsRead={() => void apiClient.markNotificationsRead()}
            onSelectEvent={handleOpenEvent}
          />
        )}

        {screen === 'system_states' && (
          <SystemStatesScreen
            lang={lang}
            onResetFilters={() => {
              setFilters(DEFAULT_FILTERS);
              navigate('map');
            }}
            onExpandRadius={() => {
              setFilters({ ...filters, radiusKm: 10 });
              setShowNearbyNow(true);
              navigate('map');
            }}
            onCreateEvent={() =>
              requireAuthThen({ type: 'create_event' }, () => {
                setEditingEvent(null);
                navigate('create_event');
              })
            }
            onHome={() => navigate('map')}
            onBack={() => navigate('map')}
          />
        )}

        </Suspense>
        {showMobileBottomNav && (
          <nav className="app-mobile-nav flex-none" aria-label={lang === 'kz' ? 'Бөлімдер' : 'Разделы'}>
            <button type="button" onClick={() => navigate('map')} aria-current={screen === 'map' || screen === 'list' ? 'page' : undefined}>
              <MapIcon size={20} /><span>{t.nav.map}</span>
            </button>
            {showPersonalNav && (
              <>
                <button type="button" aria-current={screen === 'my_saved' ? 'page' : undefined}
                  onClick={() => requireAuthThen({ type: 'navigate', screen: 'my_saved' }, () => navigate('my_saved'))}>
                  <Bookmark size={20} /><span>{t.nav.favorites}</span>
                </button>
                <button type="button" aria-current={screen === 'my_events' ? 'page' : undefined}
                  onClick={() => requireAuthThen({ type: 'navigate', screen: 'my_events' }, () => navigate('my_events'))}>
                  <CalendarDays size={20} /><span>{t.nav.my}</span>
                </button>
              </>
            )}
            {currentRole === 'moderator' && <button type="button" onClick={() => navigate('moderation')}
              aria-current={screen === 'moderation' ? 'page' : undefined}>
              <ShieldCheck size={20} /><span>{t.nav.queue}</span>
            </button>}
            {currentRole === 'admin' && <button type="button" onClick={() => navigate('admin')}
              aria-current={screen === 'admin' ? 'page' : undefined}>
              <Settings2 size={20} /><span>{t.admin.title}</span>
            </button>}
            <button type="button" onClick={() => navigate('profile')} aria-current={screen === 'profile' ? 'page' : undefined}>
              <UserRound size={20} /><span>{t.nav.profile}</span>
            </button>
          </nav>
        )}
      </div>

      <FilterSheet
        open={showFilters}
        lang={lang}
        filters={filters}
        categories={catalogCategories}
        matchedCount={filteredEvents.length}
        onChange={setFilters}
        onReset={() => setFilters(DEFAULT_FILTERS)}
        onClose={() => setShowFilters(false)}
      />

      <NearbyNowSheet
        open={showNearbyNow}
        lang={lang}
        categories={catalogCategories}
        userPosition={userPosition}
        onUpdatePosition={setUserPosition}
        onSelectEvent={handleOpenEvent}
        onCreateEvent={() =>
          requireAuthThen({ type: 'create_event' }, () => {
            setEditingEvent(null);
            navigate('create_event');
          })
        }
        onClose={() => setShowNearbyNow(false)}
      />

      <TelegramAuthModal
        open={showAuthModal}
        lang={lang}
        contextEventTitle={contextEventForAuth}
        miniApp={miniAppAuth && {
          loading: miniAppAuth.loading,
          error: miniAppAuth.result?.error,
          retry: authenticateMiniApp,
        }}
        onSuccess={handleAuthSuccess}
        onClose={() => {
          if (pendingAction?.type === 'report') pendingAction.complete({ ok: false, cancelled: true });
          setShowAuthModal(false);
          setPendingAction(null);
        }}
      />

      {toast && (
        <div className="app-toast fixed left-1/2 -translate-x-1/2 z-[60] max-w-[340px] bg-slate-900 text-white text-xs font-semibold px-4 py-2 rounded-full shadow-xl whitespace-nowrap truncate">
          {toast}
        </div>
      )}
    </div>
  );
}
