import { CalendarDays, List, Map as MapIcon, MapPin, Search, SlidersHorizontal, UsersRound, X } from 'lucide-react';
import type { EventFilters, GeoPoint, PublicEvent, TimelineFilter } from '../types/database';
import { TRANSLATIONS, type Lang } from '../i18n/translations';
import { ASTANA_CENTER, formatAlmatyDateTime, haversineKm, isEventLiveNow } from '../utils/time';
import { CatalogNotice, EmptyFilterState } from './SystemStates';
import { eventDistance, EventPoster, EventPrice } from './EventPoster';
import type { CatalogStatus } from '../hooks/usePublicCatalog';

interface ListScreenProps {
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  events: PublicEvent[];
  filters: EventFilters;
  userPosition: GeoPoint | null;
  catalogStatus: CatalogStatus;
  onRetry: () => void;
  onChangeSearch: (query: string) => void;
  onChangeTimeline: (timeline: TimelineFilter) => void;
  onOpenFilters: () => void;
  onSelectEvent: (eventId: string) => void;
  onBackToMap: () => void;
  onResetFilters: () => void;
  onCreate: () => void;
}

export function EventListCard({ event, lang, userPosition, onOpen, onHover, selected }: {
  event: PublicEvent;
  lang: Lang;
  userPosition: GeoPoint | null;
  onOpen: () => void;
  onHover?: () => void;
  selected?: boolean;
}) {
  const { category } = event;
  const t = TRANSLATIONS[lang];
  const origin = userPosition || ASTANA_CENTER;
  const distance = event.distanceKm ?? haversineKm(origin[0], origin[1], event.lat, event.lng);
  const live = isEventLiveNow(event.starts_at, event.ends_at);

  return (
    <button type="button" className="event-tile" data-selected={selected} onClick={onOpen} onMouseEnter={onHover} onFocus={onHover}>
      <EventPoster event={event} category={category}>
        <span className="absolute inset-x-3 top-3 flex justify-between items-start gap-2">
          {live ? <span className="event-badge event-badge-live">{t.map.liveNow}</span> : <span />}
          <EventPrice price={event.price} lang={lang} />
        </span>
      </EventPoster>
      <span className="grid gap-2.5 p-3.5 sm:p-4">
        <span className="flex items-center justify-between gap-2">
          <span className="event-badge event-badge-category min-w-0">
            <span aria-hidden="true">{category.icon}</span>
            <span className="truncate">{lang === 'kz' ? category.name_kz : category.name_ru}</span>
          </span>
          <span className="shrink-0 text-xs font-semibold text-slate-600 tabular-nums">{eventDistance(distance, lang)}</span>
        </span>
        <span className="block text-[17px] tracking-tight font-extrabold leading-snug text-slate-950 [overflow-wrap:anywhere]">
          {event.title}
        </span>
        <span className="flex items-start gap-1.5 text-[13px] leading-5 text-slate-600">
          <MapPin size={15} className="mt-0.5 shrink-0 text-indigo-700" /><span className="min-w-0 truncate">{event.address}</span>
        </span>
        <span className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[12px] font-semibold text-slate-700">
          <span className="flex items-center gap-1.5"><CalendarDays size={15} className="text-indigo-700" />{formatAlmatyDateTime(event.starts_at, lang)}</span>
          <span className="flex items-center gap-1.5 tabular-nums" title={t.detail.peopleGoing}><UsersRound size={15} />{event.attendees_count}</span>
        </span>
      </span>
    </button>
  );
}

export function ListScreen({
  lang, onChangeLang, events, filters, userPosition, catalogStatus, onRetry, onChangeSearch, onChangeTimeline,
  onOpenFilters, onSelectEvent, onBackToMap, onResetFilters, onCreate,
}: ListScreenProps) {
  const t = TRANSLATIONS[lang];
  const kz = lang === 'kz';
  const filtered = Boolean(filters.search.trim() || filters.categoryIds.length || filters.radiusKm || filters.price !== 'all'
    || filters.minPrice !== undefined || filters.maxPrice !== undefined);
  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden motion-screen">
      <header className="app-screen-header flex-none px-4 pt-3 pb-2.5">
        <div className="flex items-center justify-between gap-2">
          <h1 className="brand-title">{t.list.title}</h1>
          <div className="segmented-control" aria-label={kz ? 'Тіл' : 'Язык'}>
            {(['ru', 'kz'] as const).map(code => (
              <button key={code} type="button" className="tap" aria-pressed={lang === code}
                onClick={() => onChangeLang(code)}>{code.toUpperCase()}</button>
            ))}
          </div>
        </div>
        <div className="flex gap-2 mt-3">
          <div className="flex flex-1 min-w-0 items-center gap-2 rounded-[14px] bg-[#f3f3fa] px-3 text-slate-600">
            <Search size={18} className="shrink-0" aria-hidden="true" />
            <input type="search" value={filters.search} maxLength={150} onChange={event => onChangeSearch(event.target.value)}
              placeholder={t.list.searchPlaceholder} aria-label={t.list.searchPlaceholder}
              className="h-11 min-w-0 flex-1 rounded-lg bg-transparent text-slate-950 placeholder-slate-600" />
            {filters.search && <button type="button" className="tap grid place-items-center rounded-lg" onClick={() => onChangeSearch('')}
              aria-label={kz ? 'Тазалау' : 'Очистить поиск'}><X size={16} /></button>}
          </div>
          <button type="button" className="tap tool-icon" onClick={onOpenFilters} aria-label={t.map.filtersBtn}><SlidersHorizontal size={18} /></button>
        </div>
        <div className="map-timeline">
          {(['today', 'tomorrow', 'weekend'] as const).map(key => (
            <button key={key} type="button" className="tap" aria-pressed={filters.timeline === key}
              onClick={() => onChangeTimeline(filters.timeline === key ? 'all' : key)}>{t.timeline[key]}</button>
          ))}
        </div>
      </header>

      <div className="list-scroll flex-1 min-h-0 overflow-y-auto overscroll-contain no-sb">
        <div className="mx-auto grid w-full max-w-xl gap-3 px-4 pt-3 pb-4">
          <div className="segmented-control map-switch">
            <button type="button" className="tap" aria-pressed="false" onClick={onBackToMap}><MapIcon size={17} />{t.nav.map}</button>
            <button type="button" className="tap" aria-pressed="true"><List size={17} />{t.nav.list}</button>
          </div>
          <CatalogNotice lang={lang} status={catalogStatus} retry={onRetry} />
          {!events.length && (catalogStatus === 'ready' || catalogStatus === 'cached') &&
            <EmptyFilterState lang={lang} onReset={onResetFilters} onCreate={onCreate} filtered={filtered} />}
          {events.map(event => (
            <EventListCard key={event.id} event={event} lang={lang} userPosition={userPosition} onOpen={() => onSelectEvent(event.id)} />
          ))}
        </div>
      </div>
    </div>
  );
}
