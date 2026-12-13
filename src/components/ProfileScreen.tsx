import { Bookmark, CalendarDays, ChevronRight, CircleHelp, Settings2, ShieldCheck } from 'lucide-react';
import React, { useState } from 'react';
import { AppScreen, Notification, User, UserRole } from '../types/database';
import { Lang, TRANSLATIONS } from '../i18n/translations';
import { formatAlmatyDateTime } from '../utils/time';
import { PWAInstallButton } from './PWAComponents';

interface ProfileScreenProps {
  lang: Lang;
  user: User | null;
  role: UserRole;
  notifications: Notification[];
  onNavigate: (screen: AppScreen) => void;
  onOpenAuth: () => void;
  onLogout: () => void;
  onDeleteAccount: () => Promise<string | undefined>;
  onMarkNotificationsRead: () => void;
  onSelectEvent: (eventId: string) => void;
}

export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  lang,
  user,
  role,
  notifications,
  onNavigate,
  onOpenAuth,
  onLogout,
  onDeleteAccount,
  onMarkNotificationsRead,
  onSelectEvent,
}) => {
  const t = TRANSLATIONS[lang];
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const unreadCount = notifications.filter((n) => !n.is_read).length;
  const deleteLabel = lang === 'kz' ? 'Аккаунтты жою' : 'Удалить аккаунт';

  const deleteAccount = async () => {
    setDeleting(true);
    setDeleteError(null);
    const error = await onDeleteAccount();
    setDeleting(false);
    if (error) setDeleteError(error);
  };

  return (
    <div className="motion-screen flex-1 min-h-0 flex flex-col overflow-hidden">
      <header className="app-screen-header px-5 pt-3 lg:pt-4 pb-4 border-b border-slate-200 flex-none">
        <div className="max-w-3xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-full bg-indigo-600 text-white font-bold text-base flex items-center justify-center shadow-sm">
              {user ? user.avatar_initials : 'Г'}
            </div>
            <div>
              <h1 className="brand-title">
                {user ? user.name : t.roles.guest}
              </h1>
              <p className="text-xs text-slate-500">
                {user
                  ? `Telegram ID: ${user.telegram_id} · ${t.roles[role]}`
                  : lang === 'kz'
                  ? 'Кіру жасалмаған'
                  : 'Вход не выполнен'}
              </p>
            </div>
          </div>
          {!user ? (
            <button
              onClick={onOpenAuth}
              className="app-solid-button"
            >
              {lang === 'kz' ? 'Кіру' : 'Войти'}
            </button>
          ) : (
            <button
              type="button"
              onClick={onLogout}
              className="tap px-3 rounded-xl border border-slate-300 text-slate-600 text-xs font-semibold cursor-pointer"
            >
              {lang === 'kz' ? 'Шығу' : 'Выйти'}
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-sb px-4 py-4 lg:px-6 lg:py-6">
        <div className="max-w-3xl mx-auto space-y-4">
        <section className="app-cabinet-card bg-white border divide-y divide-slate-100 shadow-sm overflow-hidden">
          <button
            onClick={() => onNavigate('my_events')}
            className="w-full flex items-center justify-between px-4 py-3.5 text-left hover:bg-slate-50 cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <CalendarDays size={19} className="text-indigo-700" />
              <div>
                <p className="text-sm font-semibold text-slate-900">{t.myEvents.title}</p>
                <p className="text-[11px] text-slate-500">
                  {lang === 'kz' ? 'Менің жарияланымдарым' : 'Черновики, модерация, отклонённые'}
                </p>
              </div>
            </div>
            <ChevronRight size={17} className="text-slate-600" />
          </button>

          <button
            onClick={() => onNavigate('my_saved')}
            className="w-full flex items-center justify-between px-4 py-3.5 text-left hover:bg-slate-50 cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <Bookmark size={19} className="text-indigo-700" />
              <div>
                <p className="text-sm font-semibold text-slate-900">{t.mySaved.title}</p>
                <p className="text-[11px] text-slate-500">
                  {lang === 'kz' ? 'Таңдаулы және жазылымдар' : 'Избранное, «Я иду» и подписки'}
                </p>
              </div>
            </div>
            <ChevronRight size={17} className="text-slate-600" />
          </button>

          {role === 'moderator' && <button type="button" onClick={() => onNavigate('moderation')}
            className="w-full flex items-center justify-between gap-2 px-4 py-3.5 text-left hover:bg-slate-50 cursor-pointer">
            <span className="flex items-center gap-3 text-sm font-semibold text-slate-900">
              <ShieldCheck size={19} className="text-indigo-700" />{t.moderation.title}
            </span>
            <ChevronRight size={17} className="text-slate-600" />
          </button>}
          {role === 'admin' && <button type="button" onClick={() => onNavigate('admin')}
            className="w-full flex items-center justify-between gap-2 px-4 py-3.5 text-left hover:bg-slate-50 cursor-pointer">
            <span className="flex items-center gap-3 text-sm font-semibold text-slate-900">
              <Settings2 size={19} className="text-indigo-700" />{t.admin.title}
            </span>
            <ChevronRight size={17} className="text-slate-600" />
          </button>}

          <button
            onClick={() => onNavigate('system_states')}
            className="w-full flex items-center justify-between px-4 py-3.5 text-left hover:bg-slate-50 cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <CircleHelp size={19} className="text-indigo-700" />
              <div>
                <p className="text-sm font-semibold text-slate-900">{t.states.title}</p>
                <p className="text-[11px] text-slate-500">
                  {lang === 'kz' ? 'Афиша және офлайн режим' : 'Афиша и офлайн-режим'}
                </p>
              </div>
            </div>
            <ChevronRight size={17} className="text-slate-600" />
          </button>
        </section>

        <div className="bg-indigo-50 rounded-2xl border border-indigo-100 p-3.5 flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-indigo-900">
              {lang === 'kz' ? 'Рядом PWA қолданбасы' : 'Приложение Рядом (PWA)'}
            </p>
            <p className="text-[11px] text-indigo-700">
              {lang === 'kz' ? 'Астана картасы офлайн да жұмыс істейді' : 'Работает офлайн и на экране «Домой»'}
            </p>
          </div>
          <PWAInstallButton lang={lang} />
        </div>

        <section>
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-xs font-bold text-slate-500 uppercase tracking-wide">
              {lang === 'kz' ? 'Хабарламалар' : 'Уведомления'} {unreadCount > 0 ? `(${unreadCount})` : ''}
            </h2>
            {unreadCount > 0 && (
              <button
                onClick={onMarkNotificationsRead}
                className="text-xs font-semibold text-indigo-600 cursor-pointer"
              >
                {lang === 'kz' ? 'Оқылды' : 'Прочитать все'}
              </button>
            )}
          </div>
          <div className="space-y-2">
            {notifications.length === 0 ? (
              <div className="app-cabinet-card bg-white border p-4 text-center text-xs text-slate-600">
                {lang === 'kz' ? 'Жаңа хабарламалар жоқ' : 'Уведомлений пока нет'}
              </div>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  onClick={() => n.event_id && onSelectEvent(n.event_id)}
                  className={`rounded-2xl border p-3 shadow-sm cursor-pointer ${
                    n.is_read
                      ? 'bg-white border-slate-200'
                      : 'bg-indigo-50/60 border-indigo-200'
                  }`}
                >
                  <p className="text-xs font-bold text-slate-900">
                    {lang === 'kz' ? n.title_kz : n.title_ru}
                  </p>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    {lang === 'kz' ? n.body_kz : n.body_ru}
                  </p>
                  <p className="text-[10px] text-slate-600 mt-1">
                    {formatAlmatyDateTime(n.created_at, lang)}
                  </p>
                </div>
              ))
            )}
          </div>
        </section>

        {user && (
          <section className="rounded-2xl bg-white border border-slate-200 p-4">
            {confirmDelete ? (
              <>
                <p className="text-sm text-slate-800">
                  {lang === 'kz'
                    ? 'Аккаунтыңыз дереу жойылады. Оқиғалар тарихында есіміңіз жасырылып көрсетіледі.'
                    : 'Вход будет закрыт сразу. Имя в истории событий будет обезличено.'}
                </p>
                {deleteError && <p role="alert" className="mt-2 text-sm text-red-700">{deleteError}</p>}
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" onClick={() => void deleteAccount()} disabled={deleting}
                    className="tap rounded-xl bg-red-600 px-4 text-sm font-semibold text-white disabled:opacity-50">
                    {deleteLabel}
                  </button>
                  <button type="button" onClick={() => setConfirmDelete(false)} disabled={deleting}
                    className="tap rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700">
                    {lang === 'kz' ? 'Бас тарту' : 'Отмена'}
                  </button>
                </div>
              </>
            ) : (
              <button type="button" onClick={() => { setDeleteError(null); setConfirmDelete(true); }}
                className="tap text-sm font-semibold text-red-700">
                {deleteLabel}
              </button>
            )}
          </section>
        )}
        </div>
      </main>
    </div>
  );
};
