import React from 'react';
import { Compass, MapPinPlus, SearchX, WifiOff } from 'lucide-react';
import { TRANSLATIONS, Lang } from '../i18n/translations';
import type { CatalogStatus } from '../hooks/usePublicCatalog';

export function CatalogNotice({ lang, status, retry, compact = false }: { lang: Lang; status: CatalogStatus; retry: () => void; compact?: boolean }) {
  if (status === 'ready' || status === 'cached') return null;
  const kz = lang === 'kz';
  const message = status === 'error' ? (kz ? 'Афишаны жүктеу мүмкін болмады' : 'Не удалось загрузить афишу')
    : status === 'offline' ? (kz ? 'Сақталған оқиғалар жоқ' : 'Сохранённых событий пока нет')
    : (kz ? 'Оқиғалар жүктелуде…' : 'Загружаем события…');
  if (status === 'loading' && !compact) {
    return <div role="status" aria-label={message} className="catalog-surface overflow-hidden">
      <div className="loading-shimmer aspect-video bg-indigo-100/85" />
      <div className="grid gap-2 p-4" aria-hidden="true">
        <div className="loading-shimmer h-4 w-2/3 rounded-md bg-slate-200" />
        <div className="loading-shimmer h-3 w-1/2 rounded-md bg-slate-100" />
      </div>
    </div>;
  }
  return (
    <div role="status" className="catalog-surface px-4 py-3 text-sm font-medium text-slate-700">
      <p className="flex items-center gap-2">
        {status === 'loading' ? <span className="size-2 rounded-full bg-indigo-600 animate-pulse" /> : <WifiOff size={17} />}
        {message}
      </p>
      {status === 'error' && (
        <button onClick={retry} className="tap text-indigo-700 font-semibold">
          {kz ? 'Қайталау' : 'Повторить'}
        </button>
      )}
    </div>
  );
}

export const EmptyFilterState: React.FC<{
  lang: Lang;
  onReset: () => void;
  onCreate?: () => void;
  filtered?: boolean;
  compact?: boolean;
}> = ({ lang, onReset, onCreate, filtered = true, compact = false }) => {
  const t = TRANSLATIONS[lang].states;
  const kz = lang === 'kz';
  const Icon = filtered ? SearchX : Compass;
  return (
    <div className={'catalog-surface ' + (compact ? 'p-3' : 'px-5 py-7 text-center')}>
      <div className={'grid place-items-center rounded-2xl bg-indigo-50 text-indigo-700 ' + (compact ? 'size-9' : 'mx-auto size-14')}>
        <Icon size={compact ? 21 : 28} aria-hidden="true" />
      </div>
      <h3 className="mt-2.5 text-[16px] font-extrabold tracking-tight text-slate-950">
        {filtered ? t.emptyFilterTitle : kz ? 'Бұл ауданда әзірге тыныш' : 'В этом районе пока тихо'}
      </h3>
      <p className="mt-1 text-[13px] text-slate-600 leading-snug">
        {filtered ? t.emptyFilterDesc : kz ? 'Оқиғаны бірінші болып қосыңыз.' : 'Станьте первым, кто добавит событие.'}
      </p>
      <div className={'mt-3 flex flex-wrap gap-2 ' + (compact ? '' : 'justify-center')}>
        {filtered && <button onClick={onReset} className="app-soft-button">{t.resetFilters}</button>}
        {onCreate && <button onClick={onCreate} className="app-solid-button"><MapPinPlus size={16} />{t.createOwn}</button>}
      </div>
    </div>
  );
};

export const NearbyEmptyState: React.FC<{
  lang: Lang;
  onExpandRadius?: () => void;
  onCreateEvent?: () => void;
}> = ({ lang, onExpandRadius, onCreateEvent }) => {
  const t = TRANSLATIONS[lang].states;
  return (
    <div className="catalog-surface px-5 py-6 text-center">
      <div className="mx-auto size-14 rounded-2xl bg-emerald-50 text-emerald-800 grid place-items-center">
        <Compass size={27} aria-hidden="true" />
      </div>
      <h3 className="mt-3 text-[16px] font-bold text-slate-900">{t.nearbyEmptyTitle}</h3>
      <p className="mt-1 text-[13px] text-slate-500 leading-snug">{t.nearbyEmptyDesc}</p>
      <div className="mt-4 flex flex-wrap gap-2 justify-center">
        {onExpandRadius && (
          <button
            onClick={onExpandRadius}
            className="app-soft-button"
          >
            {t.expandRadius}
          </button>
        )}
        {onCreateEvent && (
          <button
            onClick={onCreateEvent}
            className="app-solid-button"
          >
            {t.createOwn}
          </button>
        )}
      </div>
    </div>
  );
};

export const ForbiddenState: React.FC<{
  lang: Lang;
  onHome: () => void;
  onBack: () => void;
}> = ({ lang, onHome, onBack }) => {
  const t = TRANSLATIONS[lang].states;
  return (
    <div className="bg-white rounded-2xl border border-red-100 shadow-sm px-5 py-6 text-center">
      <div className="mx-auto w-14 h-14 rounded-full bg-red-50 flex items-center justify-center text-2xl">
        🔒
      </div>
      <p className="mt-3 text-[28px] font-extrabold text-red-600 leading-none">403</p>
      <h3 className="mt-1.5 text-[16px] font-bold text-slate-900">{t.forbiddenTitle}</h3>
      <p className="mt-1 text-[13px] text-slate-500 leading-snug">{t.forbiddenDesc}</p>
      <div className="mt-4 flex gap-2 justify-center">
        <button
          onClick={onHome}
          className="h-10 px-5 rounded-xl bg-indigo-600 text-white text-[13px] font-semibold hover:bg-indigo-700 transition cursor-pointer"
        >
          {t.toHome}
        </button>
        <button
          onClick={onBack}
          className="h-10 px-4 rounded-xl border border-slate-300 text-slate-700 text-[13px] font-semibold hover:bg-slate-50 transition cursor-pointer"
        >
          {t.back}
        </button>
      </div>
    </div>
  );
};

export const SystemStatesScreen: React.FC<{
  lang: Lang;
  onResetFilters: () => void;
  onExpandRadius: () => void;
  onCreateEvent: () => void;
  onHome: () => void;
  onBack: () => void;
}> = ({ lang, onResetFilters, onExpandRadius, onCreateEvent, onHome, onBack }) => {
  const t = TRANSLATIONS[lang].states;
  return (
    <div className="flex-1 flex flex-col bg-[#F8FAFC] overflow-hidden">
      <header className="bg-white px-5 pt-2 lg:pt-4 pb-3 border-b border-slate-200 flex-none">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <div>
            <h1 className="text-[22px] font-bold text-slate-900 leading-tight">{t.title}</h1>
            <p className="text-[13px] text-slate-500">{t.subtitle}</p>
          </div>
          <button
            onClick={onBack}
            className="h-9 px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer hover:bg-slate-50"
          >
            {t.back}
          </button>
        </div>
      </header>
      <main className="flex-1 overflow-y-auto no-sb px-4 py-4 lg:px-6 lg:py-6">
        <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          <EmptyFilterState lang={lang} onReset={onResetFilters} onCreate={onCreateEvent} />
          <NearbyEmptyState lang={lang} onExpandRadius={onExpandRadius} onCreateEvent={onCreateEvent} />
          <ForbiddenState lang={lang} onHome={onHome} onBack={onBack} />
        </div>
      </main>
    </div>
  );
};
