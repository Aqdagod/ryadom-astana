import React from 'react';
import { X } from 'lucide-react';
import { Category, EventFilters, TimelineFilter } from '../types/database';
import { Lang, TRANSLATIONS } from '../i18n/translations';

interface FilterSheetProps {
  open: boolean;
  lang: Lang;
  filters: EventFilters;
  categories: Category[];
  matchedCount: number;
  onChange: (next: EventFilters) => void;
  onReset: () => void;
  onClose: () => void;
}

const RADIUS_STEPS = [0.5, 1, 3, 5, 10];

export const FilterSheet: React.FC<FilterSheetProps> = ({
  open,
  lang,
  filters,
  categories,
  matchedCount,
  onChange,
  onReset,
  onClose,
}) => {
  if (!open) return null;
  const t = TRANSLATIONS[lang].filters;
  const tl = TRANSLATIONS[lang].timeline;

  const toggleCategory = (catId: string) => {
    const exists = filters.categoryIds.includes(catId);
    const nextIds = exists
      ? filters.categoryIds.filter((id) => id !== catId)
      : [...filters.categoryIds, catId];
    onChange({ ...filters, categoryIds: nextIds });
  };

  return (
    <div className="app-overlay z-50 flex flex-col justify-end md:items-center md:justify-center md:p-4">
      <div
        className="app-sheet-shade absolute inset-0 bg-slate-900/45 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className="app-sheet-panel motion-sheet relative w-full md:max-w-lg bg-white rounded-t-[28px] md:rounded-3xl px-5 pt-3 pb-6 shadow-2xl overflow-y-auto no-sb"
        role="dialog"
        data-keyboard-scroll
        aria-modal="true"
        aria-label={t.title}
      >
        <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mb-3 md:hidden" />
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">{t.title}</h2>
          <div className="flex items-center gap-2">
            <button onClick={onReset} className="tap text-sm font-semibold text-indigo-700 cursor-pointer">{t.reset}</button>
            <button onClick={onClose} className="tap tool-icon" aria-label={lang === 'kz' ? 'Жабу' : 'Закрыть'}><X size={17} /></button>
          </div>
        </div>

        <h3 className="text-sm font-semibold text-slate-500 mt-3 mb-2">{t.categories}</h3>
        <div className="flex flex-wrap gap-2 text-sm font-semibold">
          {categories
            .filter((c) => c.is_active)
            .map((cat) => {
              const active = filters.categoryIds.includes(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleCategory(cat.id)}
                  className={`tap px-4 rounded-full transition cursor-pointer ${
                    active
                      ? 'bg-indigo-600 text-white'
                      : 'bg-[#F8FAFC] border border-slate-200 text-slate-700'
                  }`}
                >
                  {cat.icon} {lang === 'kz' ? cat.name_kz : cat.name_ru}
                </button>
              );
            })}
        </div>

        <div className="mt-5 space-y-3">
          <label className="block text-sm font-semibold text-slate-700">
            {lang === 'kz' ? 'Іздеу' : 'Поиск'}
            <input value={filters.search} maxLength={150}
              onChange={(event) => onChange({ ...filters, search: event.target.value })}
              placeholder={TRANSLATIONS[lang].list.searchPlaceholder}
              className="tap mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-normal" />
          </label>
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-slate-700">{lang === 'kz' ? 'Баға' : 'Цена'}</legend>
            <div className="flex gap-2">
              {(['all', 'free', 'paid'] as const).map((price, i) => (
                <button key={price} type="button" aria-pressed={filters.price === price}
                  onClick={() => onChange({ ...filters, price })}
                  className={'tap flex-1 rounded-xl border text-sm font-semibold ' +
                    (filters.price === price ? 'border-indigo-600 bg-indigo-50 text-indigo-700' : 'border-slate-200 text-slate-700')}>
                  {(lang === 'kz' ? ['Барлығы', 'Тегін', 'Ақылы'] : ['Все', 'Бесплатно', 'Платно'])[i]}
                </button>
              ))}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <label className="text-xs font-semibold text-slate-600">
                {lang === 'kz' ? 'Бастап, ₸' : 'От, ₸'}
                <input type="number" min="0" value={filters.minPrice ?? ''}
                  onChange={(event) => onChange({ ...filters, minPrice: event.target.value === '' ? undefined : Math.max(0, event.target.valueAsNumber) })}
                  className="tap mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3" />
              </label>
              <label className="text-xs font-semibold text-slate-600">
                {lang === 'kz' ? 'Дейін, ₸' : 'До, ₸'}
                <input type="number" min="0" value={filters.maxPrice ?? ''}
                  onChange={(event) => onChange({ ...filters, maxPrice: event.target.value === '' ? undefined : Math.max(0, event.target.valueAsNumber) })}
                  className="tap mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3" />
              </label>
            </div>
            {filters.minPrice !== undefined && filters.maxPrice !== undefined && filters.minPrice > filters.maxPrice && (
              <p role="alert" className="mt-1 text-xs text-red-700">
                {lang === 'kz' ? 'Ең төменгі баға ең жоғары бағадан аспауы керек.' : 'Минимальная цена не может превышать максимальную.'}
              </p>
            )}
          </fieldset>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm font-semibold text-slate-700">
              {t.radius}
              <select value={filters.radiusKm} aria-label={t.radius}
                onChange={(event) => onChange({ ...filters, radiusKm: Number(event.target.value) })}
                className="tap mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-2">
                <option value={0}>{lang === 'kz' ? 'Бүкіл қала' : 'Весь город'}</option>
                {RADIUS_STEPS.map((radius) => (
                  <option key={radius} value={radius}>{radius < 1 ? radius * 1000 + ' м' : radius + ' км'}</option>
                ))}
              </select>
            </label>
            <label className="text-sm font-semibold text-slate-700">
              {lang === 'kz' ? 'Сұрыптау' : 'Сортировка'}
              <select value={filters.sort} aria-label={lang === 'kz' ? 'Сұрыптау' : 'Сортировка'}
                onChange={(event) => onChange({ ...filters, sort: event.target.value as EventFilters['sort'] })}
                className="tap mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-2">
                <option value="time">{lang === 'kz' ? 'Уақыты бойынша' : 'По времени'}</option>
                <option value="distance">{lang === 'kz' ? 'Қашықтығы бойынша' : 'По расстоянию'}</option>
              </select>
            </label>
          </div>
        </div>

        <h3 className="text-sm font-semibold text-slate-500 mt-5 mb-2">{t.when}</h3>
        <div className="flex gap-2 text-sm font-semibold">
          {(['today', 'tomorrow', 'weekend'] as TimelineFilter[]).map((key) => {
            const active = filters.timeline === key;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  onChange({ ...filters, timeline: active ? 'all' : key })
                }
                className={`tap flex-1 rounded-full transition cursor-pointer ${
                  active
                    ? 'bg-indigo-50 text-indigo-600 border border-indigo-600'
                    : 'bg-[#F8FAFC] border border-slate-200 text-slate-700'
                }`}
              >
                {tl[key]}
              </button>
            );
          })}
        </div>

        <button
          onClick={onClose}
          className="tap w-full h-14 rounded-2xl bg-indigo-600 text-white font-bold mt-6 shadow-lg shadow-indigo-300 hover:bg-indigo-700 transition cursor-pointer"
        >
          {t.showPrefix} {matchedCount} {t.eventsWord}
        </button>
      </div>
    </div>
  );
};
