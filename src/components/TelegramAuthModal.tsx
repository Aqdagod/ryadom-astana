import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Lang, TRANSLATIONS } from '../i18n/translations';
import { apiClient, type TelegramWidgetPayload, type WebLoginChallenge } from '../services/apiClient';
import type { ApiError, User } from '../types/database';

interface TelegramAuthModalProps {
  open: boolean;
  lang: Lang;
  contextEventTitle?: string;
  miniApp?: { loading: boolean; error?: ApiError | null; retry: () => void };
  onSuccess: (user: User) => void;
  onClose: () => void;
}

declare global {
  interface Window {
    onTelegramAuth?: (user: TelegramWidgetPayload) => void;
  }
}

const WEB_POLL_INTERVAL = 2000;
const WEB_POLL_DURATION = 180000;
type WebLoginError = ApiError | 'timeout' | 'unavailable';

export function telegramAuthErrorText(error: ApiError, lang: Lang, miniApp = false) {
  const kz = lang === 'kz';
  if (error.status === 401 && miniApp) {
    return kz ? 'Қолданбаны Telegram ботынан қайта ашыңыз.' : 'Откройте приложение заново из чата с ботом.';
  }
  if (error.status === 401) return kz ? 'Telegram арқылы қайта кіріңіз.' : 'Подтвердите вход в Telegram повторно.';
  if (error.status === 403) {
    if (error.code === 'USER_DEACTIVATED') return kz ? 'Аккаунт бұғатталған.' : 'Аккаунт заблокирован.';
    return kz ? 'Құқық жеткіліксіз.' : 'Недостаточно прав.';
  }
  if (error.status === 429) {
    if (error.retryAfter) return kz ? error.retryAfter + ' секундтан кейін қайталаңыз.' : 'Повторите через ' + error.retryAfter + ' сек.';
    return kz ? 'Сұраулар тым көп. Кейін қайталаңыз.' : 'Слишком много запросов. Повторите позже.';
  }
  return kz ? 'Telegram арқылы кіру мүмкін болмады.' : error.message;
}

export function TelegramAuthModal({ open, lang, contextEventTitle, miniApp, onSuccess, onClose }: TelegramAuthModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [widgetFailed, setWidgetFailed] = useState(false);
  const [webStarting, setWebStarting] = useState(false);
  const [webAttempt, setWebAttempt] = useState<{ challenge: WebLoginChallenge; deadline: number } | null>(null);
  const [webError, setWebError] = useState<WebLoginError | null>(null);
  const widgetContainerRef = useRef<HTMLDivElement>(null);
  const widgetSubmitting = useRef(false);
  const webController = useRef<AbortController | null>(null);
  const botUsername = import.meta.env.VITE_TELEGRAM_BOT_USERNAME || '';
  const isMiniApp = Boolean(miniApp);
  const finishAuth = useEffectEvent((user: User) => onSuccess(user));

  useEffect(() => {
    if (!open || isMiniApp || !botUsername || !widgetContainerRef.current) return;
    const container = widgetContainerRef.current;
    let active = true;
    let retryAt = 0;
    setLoading(false);
    setError(null);
    setWidgetFailed(false);

    const callback = async (payload: TelegramWidgetPayload) => {
      if (!active || widgetSubmitting.current || webController.current || Date.now() < retryAt) return;
      widgetSubmitting.current = true;
      setLoading(true);
      setError(null);
      const result = await apiClient.authTelegram(payload);
      if (!active) return;
      setLoading(false);
      widgetSubmitting.current = false;
      if (result.error) {
        retryAt = Date.now() + (result.error.retryAfter ?? 0) * 1000;
        setError(result.error);
      } else if (result.data) {
        finishAuth(result.data);
      }
    };

    window.onTelegramAuth = (payload) => void callback(payload);
    const script = document.createElement('script');
    script.src = 'https://telegram.org/js/telegram-widget.js?22';
    script.async = true;
    script.setAttribute('data-telegram-login', botUsername);
    script.setAttribute('data-size', 'large');
    script.setAttribute('data-radius', '14');
    script.setAttribute('data-userpic', 'false');
    script.setAttribute('data-request-access', 'write');
    script.setAttribute('data-onauth', 'onTelegramAuth(user)');
    script.onerror = () => { if (active) setWidgetFailed(true); };
    container.appendChild(script);

    return () => {
      active = false;
      widgetSubmitting.current = false;
      script.onerror = null;
      container.replaceChildren();
      delete window.onTelegramAuth;
    };
  }, [open, isMiniApp, botUsername]);

  useEffect(() => {
    if (!open || isMiniApp) return;
    setWebStarting(false);
    setWebAttempt(null);
    setWebError(null);
    return () => {
      webController.current?.abort();
      webController.current = null;
    };
  }, [open, isMiniApp]);

  useEffect(() => {
    const controller = webController.current;
    if (!open || isMiniApp || !webAttempt || !controller) return;
    let timer: ReturnType<typeof setTimeout>;
    let nextAt = 0;
    let polling = false;

    const finish = (error: WebLoginError | null) => {
      controller.abort();
      webController.current = null;
      setWebAttempt(null);
      setWebError(error);
    };
    const schedule = (delay: number) => {
      nextAt = Date.now() + delay;
      timer = setTimeout(() => void poll(), delay);
    };
    const poll = async () => {
      if (controller.signal.aborted || polling) return;
      if (Date.now() >= webAttempt.deadline) return finish('timeout');
      polling = true;
      const result = await apiClient.pollWebLogin(webAttempt.challenge, controller.signal);
      polling = false;
      if (controller.signal.aborted) return;
      if (result.data) {
        finish(null);
        finishAuth(result.data);
      } else if (result.error && result.error.status !== 429 && result.error.status < 500) {
        finish(result.error.status === 401 ? 'timeout' : result.error);
      } else if (Date.now() >= webAttempt.deadline) {
        finish('timeout');
      } else {
        schedule(Math.max(WEB_POLL_INTERVAL, (result.error?.retryAfter ?? 0) * 1000));
      }
    };
    const resume = () => {
      if (document.visibilityState === 'visible' && !polling && Date.now() >= nextAt) {
        clearTimeout(timer);
        void poll();
      }
    };

    schedule(WEB_POLL_INTERVAL);
    const deadline = setTimeout(() => {
      if (!polling && !controller.signal.aborted) finish('timeout');
    }, Math.max(0, webAttempt.deadline - Date.now()));
    document.addEventListener('visibilitychange', resume);
    return () => {
      clearTimeout(timer);
      clearTimeout(deadline);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [open, isMiniApp, webAttempt]);

  const startWebLogin = async () => {
    if (webController.current || widgetSubmitting.current) return;
    const controller = new AbortController();
    webController.current = controller;
    setWebStarting(true);
    setWebError(null);
    setError(null);
    const popup = window.open('about:blank', '_blank');
    if (popup) popup.opener = null;
    const result = await apiClient.initWebLogin(controller.signal);
    if (controller.signal.aborted) {
      popup?.close();
      return;
    }
    setWebStarting(false);
    if (result.error || !result.data
      || !/^[A-Za-z0-9_-]{43}$/.test(result.data.token)
      || result.data.bot_url !== 'https://t.me/' + botUsername + '?start=web_' + result.data.token) {
      popup?.close();
      webController.current = null;
      setWebError(result.error ?? 'unavailable');
      return;
    }
    setWebAttempt({ challenge: result.data, deadline: Date.now() + WEB_POLL_DURATION });
    try {
      if (popup && !popup.closed) popup.location.replace(result.data.bot_url);
    } catch {
      popup?.close();
    }
  };

  if (!open) return null;
  const t = TRANSLATIONS[lang].auth;
  const busy = miniApp?.loading ?? (loading || webStarting);
  const authError = miniApp ? miniApp.error : error;
  const dismiss = () => {
    if (busy) return;
    webController.current?.abort();
    onClose();
  };

  return (
    <div className="app-overlay z-[55] flex flex-col justify-end md:items-center md:justify-center md:p-4">
      <div className="app-sheet-shade absolute inset-0 bg-slate-900/55 backdrop-blur-[2px]" onClick={dismiss} />
      <div className="app-sheet-panel motion-sheet relative w-full md:max-w-md bg-white rounded-t-[28px] md:rounded-3xl px-6 pt-3 pb-7 shadow-2xl overflow-y-auto no-sb"
        role="dialog" aria-modal="true" aria-label={t.title} aria-busy={busy}>
        <button
          onClick={dismiss}
          disabled={busy}
          className="tap absolute top-4 right-4 rounded-full text-slate-500 text-xl cursor-pointer disabled:opacity-50"
          aria-label={t.notNow}
        >✕</button>
        <h3 className="text-center text-xl font-bold text-slate-900 mt-7">{t.title}</h3>
        {!miniApp && <p className="text-center text-sm text-slate-500 mt-1.5 leading-relaxed">{t.desc}</p>}

        {!miniApp && botUsername && <div ref={widgetContainerRef} className={!webAttempt && !webStarting ? 'flex justify-center mt-4' : 'hidden'} />}
        {!miniApp && botUsername && !webAttempt && (
          <button type="button" onClick={startWebLogin} disabled={busy}
            className="app-soft-button mt-3 w-full">
            {t.webBotLogin}
          </button>
        )}
        {!miniApp && webAttempt && (
          <div className="mt-3 grid gap-2 text-center">
            <p role="status" className="text-sm text-slate-700">{t.webWaiting}</p>
            <a href={webAttempt.challenge.bot_url} target="_blank" rel="noopener noreferrer" className="app-soft-button">
              {t.webOpenBot}
            </a>
          </div>
        )}
        {!miniApp && webError && (
          <p role="alert" className="mt-2 text-center text-sm text-red-700">
            {webError === 'timeout' ? t.webExpired : webError === 'unavailable' ? t.webUnavailable : telegramAuthErrorText(webError, lang)}
          </p>
        )}
        {busy && <p role="status" className="mt-2 text-center text-sm">{lang === 'kz' ? 'Кіру тексерілуде…' : 'Проверяем вход…'}</p>}
        {authError && (
          <p role="alert" className="mt-2 text-center text-sm text-red-700">{telegramAuthErrorText(authError, lang, isMiniApp)}</p>
        )}
        {miniApp && !busy && authError?.status !== 401 && authError?.status !== 403 && (
          <button type="button" onClick={miniApp.retry}
            className="tap mt-3 w-full rounded-xl bg-indigo-600 px-3 text-sm font-semibold text-white">
            {lang === 'kz' ? 'Telegram арқылы кіру' : 'Войти через Telegram'}
          </button>
        )}
        {!miniApp && (!botUsername || widgetFailed) && (
          <p role="alert" className="mt-2 text-center text-sm text-red-700">
            {lang === 'kz' ? 'Telegram виджеті қолжетімсіз.' : 'Виджет Telegram недоступен.'}
          </p>
        )}

        <div className="rounded-xl bg-emerald-50 p-3 mt-4">
          <p className="text-xs text-slate-700 leading-snug">
            {contextEventTitle
              ? lang === 'kz'
                ? 'Кіргеннен кейін «' + contextEventTitle + '» оқиғасына ораласыз.'
                : 'После входа вы вернётесь к событию «' + contextEventTitle + '».'
              : t.returnNote}
          </p>
        </div>
        <p className="rounded-xl bg-slate-50 p-3 mt-2.5 text-xs text-slate-600">{t.privacyNote}</p>
        <button
          onClick={dismiss}
          disabled={busy}
          className="tap w-full mt-2 text-sm font-medium text-slate-500 cursor-pointer disabled:opacity-50"
        >{t.notNow}</button>
      </div>
    </div>
  );
}
