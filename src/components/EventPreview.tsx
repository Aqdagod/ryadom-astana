import { ArrowUpRight, CalendarDays, MapPin, X } from 'lucide-react';
import type { Category, Event } from '../types/database';
import { TRANSLATIONS, type Lang } from '../i18n/translations';
import { formatAlmatyDateTime, isEventLiveNow } from '../utils/time';
import { EventPoster, EventPrice } from './EventPoster';

export function EventPreview({ event, category, lang, onOpen, onClose }: {
  event: Event;
  category?: Category | null;
  lang: Lang;
  onOpen: () => void;
  onClose: () => void;
}) {
  const t = TRANSLATIONS[lang];
  const live = isEventLiveNow(event.starts_at, event.ends_at);
  return (
    <section className="glass-panel event-preview motion-sheet w-full" aria-label={event.title}>
      <button type="button" className="event-preview-link" onClick={onOpen}>
        <EventPoster event={event} category={category} className="event-preview-poster" />
        <span className="min-w-0 grid gap-1 text-left">
          <span className="flex items-center gap-1.5 flex-wrap">
            {live && <span className="event-badge event-badge-live">{t.map.liveNow}</span>}
            <EventPrice price={event.price} lang={lang} />
          </span>
          <span className="line-clamp-2 font-bold leading-snug text-slate-950">{event.title}</span>
          <span className="flex items-center gap-1.5 text-xs leading-4 text-slate-600">
            <CalendarDays size={13} className="shrink-0" /> {formatAlmatyDateTime(event.starts_at, lang)}
          </span>
          <span className="flex items-center gap-1.5 min-w-0 text-xs text-slate-600">
            <MapPin size={13} className="shrink-0" /><span className="truncate">{event.address}</span>
          </span>
        </span>
        <ArrowUpRight size={18} className="text-indigo-700 shrink-0 preview-arrow" aria-hidden="true" />
      </button>
      <button type="button" className="tap preview-close" onClick={onClose} aria-label={lang === 'kz' ? 'Жабу' : 'Закрыть'}>
        <X size={17} />
      </button>
    </section>
  );
}
