import { eventDistance, EventPoster } from './EventPoster';
import { useEffect, useState } from 'react';
import type { Category, GeoPoint, NearbyEventResult } from '../types/database';
import { Lang, TRANSLATIONS } from '../i18n/translations';
import { ASTANA_DISTRICTS, formatAlmatyDateTime, isEventLiveNow, isWithinAstana } from '../utils/time';
import { requestUserPosition } from '../utils/location';
import { apiClient } from '../services/apiClient';
import { NearbyEmptyState } from './SystemStates';

interface NearbyNowSheetProps {
  open: boolean;
  lang: Lang;
  categories: Category[];
  userPosition: GeoPoint | null;
  onUpdatePosition: (coords: GeoPoint) => void;
  onSelectEvent: (eventId: string) => void;
  onCreateEvent: () => void;
  onClose: () => void;
}

export function NearbyNowSheet({
  open, lang, categories, userPosition, onUpdatePosition, onSelectEvent, onCreateEvent, onClose,
}: NearbyNowSheetProps) {
  const [geoStatus, setGeoStatus] = useState<'loading' | 'granted' | 'denied'>('loading');
  const [districtId, setDistrictId] = useState<string | null>(null);
  const [radiusKm, setRadiusKm] = useState(5);
  const [results, setResults] = useState<NearbyEventResult[]>([]);
  const [searchStatus, setSearchStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retry, setRetry] = useState(0);
  const t = TRANSLATIONS[lang].map;

  const district = ASTANA_DISTRICTS.find((item) => item.id === districtId);
  const position = userPosition && isWithinAstana(...userPosition) ? userPosition : null;
  const latitude = district?.lat ?? position?.[0];
  const longitude = district?.lng ?? position?.[1];
  const locationLabel = district ? (lang === 'kz' ? district.name_kz : district.name_ru)
    : position ? (lang === 'kz' ? 'Менің геолокациям' : 'Моя геопозиция') : 'Астана';

  useEffect(() => {
    if (!open) {
      setDistrictId(null);
      setResults([]);
      return;
    }
    if (districtId) return;
    if (userPosition) {
      setGeoStatus(isWithinAstana(...userPosition) ? 'granted' : 'denied');
      return;
    }

    let active = true;
    setGeoStatus('loading');
    void requestUserPosition().then((point) => {
      if (!active) return;
      if (point) onUpdatePosition(point);
      setGeoStatus(point && isWithinAstana(...point) ? 'granted' : 'denied');
    });
    return () => { active = false; };
  }, [open, userPosition, districtId, onUpdatePosition]);

  useEffect(() => {
    if (!open || latitude === undefined || longitude === undefined) return;
    const controller = new AbortController();
    setSearchStatus('loading');
    void apiClient.getNearbyEventsRPC({
      lat: latitude, lng: longitude, radiusKm, signal: controller.signal,
    }).then((result) => {
      if (controller.signal.aborted) return;
      setResults(result.data ?? []);
      setSearchStatus(result.error ? 'error' : 'ready');
    });
    return () => controller.abort();
  }, [open, latitude, longitude, radiusKm, retry]);

  if (!open) return null;

  return (
    <div className="app-overlay z-50 flex flex-col justify-end md:items-center md:justify-center md:p-4">
      <div className="app-sheet-shade absolute inset-0 bg-slate-900/50 backdrop-blur-[2px]" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={t.nearbySheetTitle}
        className="app-sheet-panel motion-sheet relative w-full md:max-w-xl bg-white rounded-t-[28px] md:rounded-3xl px-5 pt-3 pb-7 shadow-2xl overflow-y-auto no-sb">
        <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mb-3 md:hidden" />
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">{t.nearbySheetTitle}</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {locationLabel} · {radiusKm} {t.km}
            </p>
          </div>
          <button
            onClick={onClose}
            className="tap rounded-full text-slate-500 text-lg grid place-items-center cursor-pointer"
            aria-label={lang === 'kz' ? 'Жабу' : 'Закрыть'}
          >
            ✕
          </button>
        </div>

        <div className="mt-3">
          {geoStatus === 'denied' && !district && (
            <div className="rounded-2xl bg-indigo-50 border border-indigo-100 p-3.5 mb-3">
              <p className="text-xs font-bold text-indigo-900">{t.noLocationTitle}</p>
              <p className="text-[11px] text-indigo-700 mt-0.5">{t.noLocationDesc}</p>
            </div>
          )}

          <div className="flex gap-1.5 overflow-x-auto no-sb pb-1">
            {ASTANA_DISTRICTS.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => setDistrictId(d.id)}
                aria-pressed={districtId === d.id}
                className="tap px-3 py-1.5 rounded-full bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-[11px] font-semibold text-slate-700 whitespace-nowrap transition cursor-pointer"
              >
                📍 {(lang === 'kz' ? d.name_kz : d.name_ru).split(' (')[0]}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 mt-3">
          <span className="text-[11px] font-semibold text-slate-500">Радиус</span>
          {[0.1, 1, 3, 5, 10].map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRadiusKm(r)}
              aria-pressed={radiusKm === r}
              className={`tap px-1.5 rounded-full text-[11px] font-semibold cursor-pointer ${
                radiusKm === r
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {r < 1 ? `${r * 1000} м` : `${r} ${t.km}`}
            </button>
          ))}
        </div>

        <div className="mt-4 space-y-3">
          {((geoStatus === 'loading' && !district) || (latitude !== undefined && searchStatus === 'loading')) && (
            <div className="py-8 text-center text-sm text-slate-500">
              {lang === 'kz' ? 'Геолокация анықталуда...' : 'Определяем геопозицию...'}
            </div>
          )}

          {latitude !== undefined && searchStatus === 'error' && (
            <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
              {lang === 'kz' ? 'Іздеу уақытша қолжетімсіз.' : 'Поиск рядом временно недоступен.'}
              <button className="tap ml-2 font-semibold" onClick={() => setRetry((value) => value + 1)}>
                {lang === 'kz' ? 'Қайталау' : 'Повторить'}
              </button>
            </div>
          )}

          {latitude !== undefined && searchStatus === 'ready' && results.length === 0 && (
            <NearbyEmptyState
              lang={lang}
              onExpandRadius={() => setRadiusKm(10)}
              onCreateEvent={() => {
                onClose();
                onCreateEvent();
              }}
            />
          )}

          {latitude !== undefined && searchStatus === 'ready' &&
            results.map(({ event, distanceKm }) => {
              const cat = categories.find((c) => c.id === event.category_id);
              const live = isEventLiveNow(event.starts_at, event.ends_at);
              return (
                <article
                  key={event.id}
                  onClick={() => {
                    onClose();
                    onSelectEvent(event.id);
                  }}
                  className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm flex gap-3 items-center cursor-pointer hover:border-indigo-300 transition"
                >
                  <EventPoster event={event} category={cat} className="w-[92px] self-start rounded-xl shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      {live && (
                        <span className="text-[10px] font-bold text-white bg-emerald-500 rounded-full px-2 py-0.5">
                          ● {t.liveNow}
                        </span>
                      )}
                      <span className="text-[11px] font-bold text-indigo-600 tabular-nums">
                        {distanceKm} {t.km}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-slate-900 truncate mt-1">
                      {event.title}
                    </h3>
                    <p className="text-xs text-slate-500 truncate mt-0.5">
                      {formatAlmatyDateTime(event.starts_at, lang)} · {event.address}
                    </p>
                    <div className="flex items-center justify-between mt-1.5">
                      <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 rounded-full px-2 py-0.5">
                        {event.price === 0 ? `${t.free} · 0 ₸` : `${event.price} ₸`}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        👥 {event.attendees_count} {t.goingCount}
                      </span>
                    </div>
                  </div>
                </article>
              );
            })}
        </div>
      </div>
    </div>
  );
}
