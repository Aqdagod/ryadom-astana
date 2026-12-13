import { Activity, List, Map as MapIcon, MapPin, Plus, SlidersHorizontal, UserRound } from 'lucide-react';
import type { Category, Event, EventFilters, GeoPoint, MapViewport, TimelineFilter, User } from '../types/database';
import { TRANSLATIONS, type Lang } from '../i18n/translations';
import { AstanaLeafletMap } from './AstanaLeafletMap';
import { CatalogNotice, EmptyFilterState } from './SystemStates';
import { EventPreview } from './EventPreview';
import type { CatalogStatus } from '../hooks/usePublicCatalog';

interface MapScreenProps {
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  events: Event[];
  categories: Category[];
  filters: EventFilters;
  selectedPinId: string | null;
  userPosition: GeoPoint | null;
  viewport?: MapViewport;
  focusPosition: GeoPoint | null;
  onViewportChange: (viewport: MapViewport) => void;
  onLocate: () => void;
  locating: boolean;
  catalogStatus: CatalogStatus;
  onRetry: () => void;
  unreadNotifications: number;
  currentUser: User | null;
  onSelectPin: (eventId: string | null) => void;
  onOpenEvent: (eventId: string) => void;
  onChangeTimeline: (timeline: TimelineFilter) => void;
  onOpenList: () => void;
  onOpenFilters: () => void;
  onOpenCreate: () => void;
  onOpenNearbyNow: () => void;
  onOpenProfile: () => void;
  onResetFilters: () => void;
}

export function MapScreen({
  lang, onChangeLang, events, categories, filters, selectedPinId, userPosition, viewport, focusPosition,
  onViewportChange, onLocate, locating, catalogStatus, onRetry, unreadNotifications, currentUser,
  onSelectPin, onOpenEvent, onChangeTimeline, onOpenList, onOpenFilters, onOpenCreate, onOpenNearbyNow,
  onOpenProfile, onResetFilters,
}: MapScreenProps) {
  const t = TRANSLATIONS[lang];
  const kz = lang === 'kz';
  const activeFilters = filters.categoryIds.length
    + Number(filters.price !== 'all' || filters.minPrice !== undefined || filters.maxPrice !== undefined)
    + Number(Boolean(filters.radiusKm)) + Number(Boolean(filters.search.trim()));
  const selected = events.find(event => event.id === selectedPinId);
  const empty = !events.length && (catalogStatus === 'ready' || catalogStatus === 'cached');

  return (
    <div className="map-screen flex-1 min-h-0 relative overflow-hidden">
      <AstanaLeafletMap mode="main" events={events} categories={categories} selectedEventId={selected?.id}
        onSelectEvent={onSelectPin} userPosition={userPosition} center={viewport?.center} zoom={viewport?.zoom}
        focusPosition={focusPosition} onViewportChange={onViewportChange} onLocate={onLocate} locating={locating}
        locateLabel={kz ? 'Мен қайдамын?' : 'Где я'} zoomInLabel={kz ? 'Үлкейту' : 'Приблизить'}
        zoomOutLabel={kz ? 'Кішірейту' : 'Отдалить'} />

      <header className="map-header glass-panel">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="brand-mark"><MapPin size={23} strokeWidth={2.2} aria-hidden="true" /></div>
            <div className="min-w-0">
              <h1 className="brand-title">{t.appName}</h1>
              <p className="text-xs font-semibold text-slate-600 mt-0.5 truncate">{t.city}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="segmented-control" aria-label={kz ? 'Тіл' : 'Язык'}>
              {(['ru', 'kz'] as const).map(code => (
                <button key={code} type="button" className="tap" aria-pressed={lang === code}
                  onClick={() => onChangeLang(code)}>{code.toUpperCase()}</button>
              ))}
            </div>
            <button type="button" onClick={onOpenProfile} className="tap map-profile" aria-label={t.nav.profile}>
              {currentUser ? currentUser.avatar_initials : <UserRound size={18} aria-hidden="true" />}
              {unreadNotifications > 0 && <span className="notification-dot" aria-hidden="true" />}
            </button>
          </div>
        </div>
        <div className="map-timeline" aria-label={kz ? 'Кезең' : 'Период'}>
          {(['today', 'tomorrow', 'weekend'] as const).map(key => (
            <button type="button" key={key} aria-pressed={filters.timeline === key} className="tap"
              onClick={() => onChangeTimeline(filters.timeline === key ? 'all' : key)}>
              {t.timeline[key]}
            </button>
          ))}
        </div>
      </header>

      <button type="button" className="tap glass-panel map-nearby" onClick={onOpenNearbyNow}>
        <Activity size={17} aria-hidden="true" /> {t.map.whatNearNow}
      </button>

      {empty && (
        <div className="map-feedback">
          <EmptyFilterState lang={lang} onReset={onResetFilters} onCreate={onOpenCreate} filtered={activeFilters > 0} compact />
        </div>
      )}
      {!events.length && !empty && <div className="map-feedback"><CatalogNotice lang={lang} status={catalogStatus} retry={onRetry} compact /></div>}

      <div className="map-dock">
        {selected && (
          <EventPreview key={selected.id} event={selected} category={categories.find(category => category.id === selected.category_id)}
            lang={lang} onOpen={() => onOpenEvent(selected.id)} onClose={() => onSelectPin(null)} />
        )}
        <div className="map-tools glass-panel">
          <div className="segmented-control map-switch">
            <button type="button" className="tap" aria-pressed="true"><MapIcon size={16} /> {t.nav.map}</button>
            <button type="button" className="tap" aria-pressed="false" onClick={onOpenList}><List size={17} /> {t.nav.list}</button>
          </div>
          <button type="button" className="tap tool-icon" onClick={onOpenFilters} aria-label={t.map.filtersBtn} title={t.map.filtersBtn}>
            <SlidersHorizontal size={19} />
            {activeFilters > 0 && <span className="filter-count">{activeFilters}</span>}
          </button>
          <button type="button" className="tap primary-icon" onClick={onOpenCreate}
            aria-label={kz ? 'Оқиға қосу' : 'Добавить событие'} title={kz ? 'Оқиға қосу' : 'Добавить событие'}>
            <Plus size={22} />
          </button>
        </div>
      </div>
    </div>
  );
}
