import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Bookmark, CalendarDays, Check, Flag, MapPin, Navigation, Share2, UsersRound, X } from 'lucide-react';
import { Category, Event, PublicAuthor, ReportReason, ReportSubmissionResult } from '../types/database';
import { Lang, TRANSLATIONS } from '../i18n/translations';
import { formatAlmatyDateTime, formatAlmatyTime, isEventLiveNow } from '../utils/time';
import { AstanaLeafletMap } from './AstanaLeafletMap';
import { httpsEventLink, isSameEventDay, publicEventLink } from '../utils/eventCard';
import { ReportModal } from './ReportModal';
import { EventPoster, EventPrice } from './EventPoster';

interface EventDetailScreenProps {
  event: Event;
  category?: Category;
  author?: PublicAuthor;
  authorEventsCount: number;
  lang: Lang;
  isAttending: boolean;
  attendeesCount: number;
  attendancePending: boolean;
  isFavorited: boolean;
  onBack: () => void;
  onOpenAuthor: (authorId: string) => void;
  onToggleAttend: (attending: boolean) => void;
  onToggleFavorite: () => void;
  onSubmitReport: (reason: ReportReason, comment: string) => Promise<ReportSubmissionResult>;
}

export const EventDetailScreen: React.FC<EventDetailScreenProps> = ({
  event,
  category,
  author,
  authorEventsCount,
  lang,
  isAttending,
  attendeesCount,
  attendancePending,
  isFavorited,
  onBack,
  onOpenAuthor,
  onToggleAttend,
  onToggleFavorite,
  onSubmitReport,
}) => {
  const [showReportModal, setShowReportModal] = useState(false);
  const [showRouteModal, setShowRouteModal] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shareLink, setShareLink] = useState<string>();

  const t = TRANSLATIONS[lang].detail;
  const tm = TRANSLATIONS[lang].map;
  const live = isEventLiveNow(event.starts_at, event.ends_at);
  const isPublic = event.status === 'published' && Date.parse(event.ends_at) > Date.now();
  const eventLink = httpsEventLink(event.source_url ?? event.external_url ?? undefined);

  useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(false), 2200);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  const handleShare = async () => {
    const url = publicEventLink(event.id);
    if (navigator.share) {
      try {
        await navigator.share({ title: event.title, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setShareLink(url);
    }
  };

  const destination = `${event.lat},${event.lng}`;
  const routes = [
    { label: '2ГИС', url: `https://2gis.kz/astana/directions/tab/pedestrian/points/|${event.lng},${event.lat}` },
    { label: 'Яндекс Карты', url: `https://yandex.kz/maps/?${new URLSearchParams({ rtext: `~${destination}`, rtt: 'pd' })}` },
    { label: 'Google Maps', url: `https://www.google.com/maps/dir/?${new URLSearchParams({ api: '1', destination, travelmode: 'walking' })}` },
  ];

  const kz = lang === 'kz';
  const actionButtons = (
    <div className="detail-actions">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => onToggleAttend(!isAttending)}
          disabled={!isPublic || attendancePending} aria-pressed={isAttending} aria-busy={attendancePending}
          className={'app-solid-button min-w-0 ' + (isAttending ? 'is-attending' : '')}>
          {isAttending ? <Check size={18} /> : <UsersRound size={18} />}
          <span>{isAttending ? t.goingActive : t.going}</span>
          <span aria-live="polite" aria-label={attendeesCount + ' ' + t.peopleGoing} className="attendance-count tabular-nums">{attendeesCount}</span>
        </button>
        <button type="button" className="app-soft-button" onClick={() => setShowRouteModal(true)}>
          <Navigation size={18} /> {t.route}
        </button>
      </div>
      <div className="detail-secondary-actions">
        <button type="button" disabled={!isPublic} onClick={handleShare}><Share2 size={16} />{t.share}</button>
        <button type="button" aria-pressed={isFavorited} onClick={onToggleFavorite}>
          <Bookmark size={16} fill={isFavorited ? 'currentColor' : 'none'} />{isFavorited ? t.inFavorites : t.toFavorites}
        </button>
        <button type="button" disabled={!isPublic} onClick={() => setShowReportModal(true)}><Flag size={16} />{t.report}</button>
      </div>
    </div>
  );

  return (
    <div className="motion-screen flex-1 min-h-0 flex flex-col overflow-hidden">
      <main className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
        <div className="mx-auto grid w-full max-w-5xl gap-3 p-3 sm:p-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start lg:gap-5">
          <article className="catalog-surface overflow-hidden">
            <EventPoster event={event} category={category} priority>
              <button type="button" className="tap glass-panel detail-back" onClick={onBack} aria-label={kz ? 'Артқа' : 'Назад'}>
                <ArrowLeft size={21} />
              </button>
              {live && <span className="event-badge event-badge-live absolute left-3 bottom-3">{tm.liveNow}</span>}
            </EventPoster>

            <div className="grid gap-4 px-4 py-4 sm:px-6 sm:py-5">
              <div className="flex flex-wrap items-center gap-2">
                {category && <span className="event-badge event-badge-category">
                  <span aria-hidden="true">{category.icon}</span>{kz ? category.name_kz : category.name_ru}
                </span>}
                <EventPrice price={event.price} lang={lang} />
              </div>
              <h1 className="text-[clamp(1.55rem,5.8vw,2.25rem)] font-extrabold leading-[1.13] tracking-[-.045em] text-slate-950 [overflow-wrap:anywhere]">{event.title}</h1>

              <div className="detail-facts">
                <div>
                  <span className="detail-fact-icon"><CalendarDays size={19} /></span>
                  <span className="min-w-0">
                    <strong>{formatAlmatyDateTime(event.starts_at, lang)}</strong>
                    <span>{kz ? 'Аяқталады ' : 'До '}{isSameEventDay(event.starts_at, event.ends_at) ? formatAlmatyTime(event.ends_at) : formatAlmatyDateTime(event.ends_at, lang)}</span>
                  </span>
                </div>
                <div>
                  <span className="detail-fact-icon"><MapPin size={19} /></span>
                  <span className="min-w-0"><strong>{event.address}</strong><span>{TRANSLATIONS[lang].city}</span></span>
                </div>
              </div>

              {event.description && <p className="text-sm sm:text-[15px] text-slate-700 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{event.description}</p>}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                {author && <button type="button" onClick={() => onOpenAuthor(author.id)} className="tap flex min-w-0 items-center gap-2.5 text-left cursor-pointer">
                  <span className="grid size-10 shrink-0 place-items-center rounded-[13px] bg-indigo-100 font-extrabold text-indigo-900">{author.avatar_initials}</span>
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-indigo-900 [overflow-wrap:anywhere]">{author.name}</span>
                    <span className="block text-xs text-slate-600">{t.authorLabel} · {authorEventsCount} {t.eventsLabel}</span>
                  </span>
                </button>}
                {eventLink && <a href={eventLink} target="_blank" rel="noreferrer" className="app-soft-button">
                  {event.source_url ? t.originalPost : t.externalLink}<ArrowUpRight size={15} />
                </a>}
              </div>
            </div>
          </article>

          <aside className="catalog-surface overflow-hidden lg:p-3">
            <div className="relative h-40 overflow-hidden lg:h-52 lg:rounded-[16px]">
              <AstanaLeafletMap mode="mini" center={[event.lat, event.lng]} zoom={15} />
            </div>
            <div className="hidden lg:block px-1 pt-3">{actionButtons}</div>
          </aside>
        </div>
      </main>

      <div className="app-action-dock glass-panel flex-none px-3 pt-2 lg:hidden">{actionButtons}</div>

      {copied && (
        <div role="status" className="app-toast fixed left-1/2 -translate-x-1/2 z-[51] bg-slate-900 text-white text-xs font-semibold px-4 py-2 rounded-full shadow-lg">
          {t.copied}
        </div>
      )}

      {(shareLink || showRouteModal) && (
        <div className="app-overlay z-50 flex flex-col justify-end md:items-center md:justify-center md:p-4">
          <div className="app-sheet-shade absolute inset-0 bg-slate-950/50 backdrop-blur-[2px]"
            onClick={() => { setShareLink(undefined); setShowRouteModal(false); }} />
          <section role="dialog" aria-modal="true" aria-label={shareLink ? t.linkLabel : t.route}
            className="app-sheet-panel motion-sheet relative w-full overflow-y-auto rounded-t-[28px] bg-white px-5 pt-4 shadow-2xl md:max-w-md md:rounded-3xl">
            <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-slate-300 md:hidden" aria-hidden="true" />
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-extrabold tracking-tight text-slate-950">{shareLink ? t.linkLabel : t.route}</h2>
              <button type="button" className="tap tool-icon" onClick={() => { setShareLink(undefined); setShowRouteModal(false); }}
                aria-label={kz ? 'Жабу' : 'Закрыть'}><X size={19} /></button>
            </div>
            {shareLink ? (
              <input readOnly value={shareLink} onFocus={(event) => event.currentTarget.select()} aria-label={t.linkLabel}
                className="mt-3 h-11 w-full rounded-xl border border-slate-300 px-3 text-sm" />
            ) : (
              <>
                <p className="mt-1 text-sm text-slate-600">{event.address}</p>
                <div className="mt-4 grid gap-2">
                  {routes.map(({ label, url }) => (
                    <a key={label} href={url} target="_blank" rel="noreferrer" className="app-soft-button justify-between"
                      onClick={(click) => {
                        const miniApp = window.Telegram?.WebApp;
                        if (miniApp?.initData && miniApp.openLink) {
                          click.preventDefault();
                          miniApp.openLink(url);
                        }
                      }}>
                      {label}<ArrowUpRight size={17} />
                    </a>
                  ))}
                </div>
              </>
            )}
          </section>
        </div>
      )}
      {showReportModal && <ReportModal lang={lang} onClose={() => setShowReportModal(false)} onSubmit={onSubmitReport} />}
    </div>
  );
};
