import { EventPoster } from './EventPoster';
import React, { useEffect, useRef, useState } from 'react';
import { Category, Event, EventDraftInput, EventDuplicate } from '../types/database';
import { Lang, TRANSLATIONS } from '../i18n/translations';
import {
  ASTANA_CENTER,
  ASTANA_DISTRICTS,
  buildAlmatyIso,
  formatAlmatyDateTime,
  formatAlmatyTime,
  isWithinAstana,
  toAlmatyInputValues,
} from '../utils/time';
import { AstanaLeafletMap } from './AstanaLeafletMap';
import { apiClient } from '../services/apiClient';
import { DESCRIPTION_LIMIT, httpsEventLink, isSameEventDay, requiresEventReview } from '../utils/eventCard';
import { posterIssue, POSTER_MIME_TYPES, preparePoster } from '../utils/poster';

interface CreateEventScreenProps {
  lang: Lang;
  categories: Category[];
  editingEvent?: Event | null;
  onBack: () => void;
  onSave: (input: EventDraftInput, submitImmediately: boolean) => Promise<{ ok: boolean; error?: string }>;
}

export const CreateEventScreen: React.FC<CreateEventScreenProps> = ({
  lang,
  categories,
  editingEvent,
  onBack,
  onSave,
}) => {
  const t = TRANSLATIONS[lang].create;
  const tm = TRANSLATIONS[lang].map;

  const defaultStart = editingEvent
    ? toAlmatyInputValues(editingEvent.starts_at)
    : toAlmatyInputValues(new Date(Date.now() + 2 * 3600 * 1000).toISOString());
  const defaultEnd = editingEvent
    ? toAlmatyInputValues(editingEvent.ends_at)
    : toAlmatyInputValues(new Date(Date.now() + 4 * 3600 * 1000).toISOString());

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [title, setTitle] = useState(editingEvent?.title || '');
  const [categoryId, setCategoryId] = useState(editingEvent?.category_id || categories.find((category) => category.is_active)?.id || '');
  const [description, setDescription] = useState(editingEvent?.description || '');
  const [externalUrl, setExternalUrl] = useState(editingEvent?.external_url ?? '');
  const [posterFile, setPosterFile] = useState<File>();
  const [posterPreview, setPosterPreview] = useState<string>();
  const [posterError, setPosterError] = useState<string | null>(null);
  const [preparingPoster, setPreparingPoster] = useState(false);

  const [date, setDate] = useState(defaultStart.date);
  const [endDate, setEndDate] = useState(defaultEnd.date);
  const [startTime, setStartTime] = useState(defaultStart.startTime);
  const [endTime, setEndTime] = useState(defaultEnd.startTime);

  const [lat, setLat] = useState(editingEvent?.lat || ASTANA_CENTER[0]);
  const [lng, setLng] = useState(editingEvent?.lng || ASTANA_CENTER[1]);
  const [locationPicked, setLocationPicked] = useState(!!editingEvent);
  const [address, setAddress] = useState(editingEvent?.address ?? '');
  const [district, setDistrict] = useState(editingEvent?.district || 'Есильский');
  const [priceStr, setPriceStr] = useState(String(editingEvent?.price ?? 0));

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [duplicates, setDuplicates] = useState<EventDuplicate[]>([]);
  const [duplicateStatus, setDuplicateStatus] = useState<'checking' | 'ready' | 'error'>('checking');
  const editingId = editingEvent?.id;
  const [creationId] = useState(() => crypto.randomUUID());
  const [saving, setSaving] = useState(false);
  const saveInFlight = useRef(false);
  const formBody = useRef<HTMLDivElement>(null);
  const posterUrl = posterPreview ?? editingEvent?.poster_url;
  const startsAt = editingEvent && date === defaultStart.date && startTime === defaultStart.startTime
    ? editingEvent.starts_at : buildAlmatyIso(date, startTime);
  const endsAt = editingEvent && endDate === defaultEnd.date && endTime === defaultEnd.startTime
    ? editingEvent.ends_at : buildAlmatyIso(endDate, endTime);
  const changesRequireReview = requiresEventReview(editingEvent, {
    starts_at: startsAt, ends_at: endsAt, lat, lng, address, category_id: categoryId,
  });

  useEffect(() => {
    if (!posterFile) return;
    const url = URL.createObjectURL(posterFile);
    setPosterPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [posterFile]);

  useEffect(() => {
    formBody.current?.scrollTo(0, 0);
  }, [step]);

  useEffect(() => {
    if (step !== 4) return;
    const controller = new AbortController();
    void apiClient.findEventDuplicates({
      lat, lng, title: title.trim(), startsAt, excludeId: editingId,
    }, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setDuplicates(result.data ?? []);
      setDuplicateStatus(result.error ? 'error' : 'ready');
    });
    return () => controller.abort();
  }, [step, lat, lng, title, startsAt, editingId]);

  const handlePosterFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPosterError(null);

    const issue = posterIssue(file);
    if (issue === 'type') {
      setPosterError(
        lang === 'kz' ? 'Тек JPG, PNG және WebP форматтары рұқсат етілген' : 'Допустимы только файлы JPG, PNG и WebP'
      );
      return;
    }
    if (issue === 'size') {
      setPosterError(
        lang === 'kz' ? 'Файл өлшемі 5 МБ-тан аспауы керек' : 'Размер файла не должен превышать 5 МБ'
      );
      return;
    }

    setPreparingPoster(true);
    try {
      setPosterFile(await preparePoster(file));
    } catch {
      setPosterError(lang === 'kz' ? 'Суретті ашу мүмкін болмады' : 'Не удалось открыть изображение');
    } finally {
      setPreparingPoster(false);
    }
  };

  const validateStep1 = (): boolean => {
    const errs: Record<string, string> = {};
    const titleLength = [...title.trim()].length;
    if (titleLength < 3 || titleLength > 100) {
      errs.title =
        lang === 'kz'
          ? 'Атауы 3-тен 100 таңбаға дейін болуы керек'
          : 'Название должно содержать от 3 до 100 символов';
    }
    if (!categories.some((category) => category.id === categoryId && (category.is_active || category.id === editingEvent?.category_id))) {
      errs.category = lang === 'kz' ? 'Санатты таңдаңыз' : 'Выберите категорию';
    }
    if ([...description.trim()].length > DESCRIPTION_LIMIT) {
      errs.description = lang === 'kz'
        ? `Сипаттама ${DESCRIPTION_LIMIT} таңбадан аспауы керек`
        : `Описание должно содержать не больше ${DESCRIPTION_LIMIT} символов`;
    }
    if (externalUrl.trim() && !httpsEventLink(externalUrl)) errs.externalUrl = t.externalLinkError;
    setErrors(errs);
    return Object.keys(errs).length === 0 && !posterError && !preparingPoster;
  };

  const validateStep2 = (): boolean => {
    const errs: Record<string, string> = {};
    const sMs = Date.parse(startsAt);
    const eMs = Date.parse(endsAt);
    if (!date || !endDate) errs.date = lang === 'kz' ? 'Басталу және аяқталу күндерін таңдаңыз' : 'Укажите даты начала и окончания';
    if (!Number.isFinite(sMs) || sMs < Date.now()) {
      errs.startTime = lang === 'kz'
        ? 'Болашақ басталу күні мен уақытын таңдаңыз' : 'Укажите дату и время начала в будущем';
    }
    if (!Number.isFinite(eMs) || eMs <= sMs) {
      errs.endTime = lang === 'kz'
        ? 'Аяқталу уақыты басталуынан кейін болуы тиіс' : 'Окончание должно быть позже начала';
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const validateStep3 = (): boolean => {
    const errs: Record<string, string> = {};
    if (!locationPicked) {
      errs.location = lang === 'kz' ? 'Картадан нүктені таңдаңыз' : 'Выберите точку на карте';
    } else if (!isWithinAstana(lat, lng)) {
      errs.location =
        lang === 'kz'
          ? 'Нүкте Астана аумағында болуы тиіс'
          : 'Точка должна находиться в пределах Астаны';
    }
    if (!address.trim()) {
      errs.address =
        lang === 'kz' ? 'Мекенжайды енгізіңіз' : 'Укажите адрес или ориентир в Астане';
    }
    const priceNum = Number(priceStr);
    if (priceStr.trim() === '' || !Number.isFinite(priceNum) || priceNum < 0) {
      errs.price = lang === 'kz' ? 'Бағасы ≥ 0 болуы тиіс' : 'Цена должна быть ≥ 0';
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleNext = () => {
    if (step === 1 && validateStep1()) setStep(2);
    else if (step === 2 && validateStep2()) setStep(3);
    else if (step === 3 && validateStep3()) {
      setDuplicates([]);
      setDuplicateStatus('checking');
      setStep(4);
    }
  };

  const handleStepBack = () => {
    setErrors({});
    setSubmitError(null);
    if (step === 1) onBack();
    else setStep((step - 1) as 1 | 2 | 3);
  };

  const handleFinalSave = async (submitImmediately: boolean) => {
    if (saveInFlight.current) return;
    setSubmitError(null);
    if (!validateStep1()) { setStep(1); return; }
    if (!validateStep2()) { setStep(2); return; }
    if (!validateStep3()) { setStep(3); return; }
    saveInFlight.current = true;
    setSaving(true);
    try {
      const res = await onSave(
        {
          id: editingId,
          creation_id: creationId,
          expected_updated_at: editingEvent?.updated_at,
          title: title.trim(),
          description: description.trim(),
          category_id: categoryId,
          starts_at: startsAt,
          ends_at: endsAt,
          lat,
          lng,
          address: address.trim(),
          district,
          price: Number(priceStr),
          poster_url: editingEvent?.poster_url,
          poster_file: posterFile,
          external_url: externalUrl,
        },
        submitImmediately,
      );
      if (!res.ok) setSubmitError(res.error || t.saveError);
    } catch {
      setSubmitError(t.saveError);
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
  };

  const selectedCat = categories.find((c) => c.id === categoryId);
  const priceNum = Number(priceStr) || 0;

  return (
    <div className="app-form-screen motion-screen flex-1 min-h-0 flex flex-col overflow-hidden">
      <header className="app-screen-header px-2 pt-1 flex-none">
        <div className="max-w-2xl mx-auto flex items-center gap-1">
          <button
            onClick={handleStepBack}
            disabled={saving}
            className="tap rounded-full text-slate-800 text-xl cursor-pointer"
            aria-label={lang === 'kz' ? 'Артқа' : 'Назад'}
          >
            ←
          </button>
          <h1 className="text-lg font-bold text-slate-900">
            {editingEvent ? t.editHeader : t.header}
          </h1>
        </div>
      </header>

      <div className="px-5 pt-2.5 pb-3 flex-none bg-white border-b border-slate-100">
        <div className="max-w-2xl mx-auto">
          <div className="flex justify-between text-xs font-medium mb-2">
            <span className="text-indigo-600 font-semibold">
              {step === 1 ? t.step1 : step === 2 ? t.step2 : step === 3 ? t.step3 : t.previewStep}
            </span>
          </div>
          <div className="flex gap-1.5">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className={`h-1.5 flex-1 rounded-full transition-colors ${
                  step >= idx ? 'bg-indigo-600' : 'bg-slate-200'
                }`}
              />
            ))}
          </div>
        </div>
      </div>

      <div ref={formBody} data-keyboard-scroll className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-sb px-5 py-4">
        <div className="max-w-2xl mx-auto space-y-4">
        {editingEvent?.previous_rejection_reason && (
          <div className="rounded-xl bg-red-50 border border-red-100 p-3 text-sm text-red-800 break-words">
            <p className="font-semibold">{TRANSLATIONS[lang].myEvents.rejectionTitle}</p>
            <p>{editingEvent.previous_rejection_reason}</p>
          </div>
        )}
        {step === 1 && (
          <>
            <div>
              <label className="text-sm font-semibold text-slate-800">{t.posterLabel}</label>
              <label className="w-full mt-1.5 aspect-video rounded-2xl border-2 border-dashed border-indigo-300 bg-indigo-50/60 flex flex-col items-center justify-center gap-1 cursor-pointer overflow-hidden relative">
                <input
                  type="file"
                  accept={POSTER_MIME_TYPES.join(',')}
                  disabled={preparingPoster}
                  onChange={(e) => void handlePosterFile(e)}
                  aria-label={t.posterLabel}
                  className="sr-only"
                />
                {preparingPoster ? (
                  <span role="status" className="text-xs font-semibold text-indigo-600">
                    {t.preparingPoster}
                  </span>
                ) : posterUrl ? (
                  <>
                    <img
                      src={posterUrl}
                      alt={t.posterLabel}
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute bottom-1.5 right-2 bg-slate-900/75 text-white text-[10px] font-semibold px-2 py-0.5 rounded-full">
                      {lang === 'kz' ? 'Өзгерту' : 'Изменить'}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-2xl">🖼️</span>
                    <span className="text-sm font-semibold text-indigo-600">{t.uploadPoster}</span>
                    <span className="text-xs text-slate-500">{t.posterHint}</span>
                  </>
                )}
              </label>
              {posterError && (
                <div className="flex items-center justify-between gap-3">
                  <p role="alert" className="text-xs text-red-600">{posterError}</p>
                  <button type="button" className="tap shrink-0 text-xs text-indigo-700" onClick={() => setPosterError(null)}>
                    {t.keepPoster}
                  </button>
                </div>
              )}
            </div>

            <div>
              <div className="flex justify-between">
                <label className="text-sm font-semibold text-slate-800" htmlFor="ev-title">
                  {t.titleLabel}
                </label>
                <span className="text-[11px] text-slate-400 tabular-nums">
                  {[...title.trim()].length} / 100
                </span>
              </div>
              <input
                id="ev-title"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (errors.title) setErrors({ ...errors, title: '' });
                }}
                placeholder={lang === 'kz' ? 'Мысалы: Astana Dev Night хакатоны' : 'Например: Вечерняя лекция в Astana Hub'}
                className={`w-full h-12 mt-1.5 px-4 rounded-xl bg-white text-sm text-slate-900 outline-none ${
                  errors.title
                    ? 'border-2 border-red-500'
                    : 'border border-slate-300 focus:border-indigo-500'
                }`}
              />
              {errors.title && (
                <p className="text-xs text-red-600 mt-1.5 flex items-center gap-1">
                  ⚠ {errors.title}
                </p>
              )}
            </div>

            <div>
              <label className="text-sm font-semibold text-slate-800">{t.categoryLabel}</label>
              <div className="flex flex-wrap gap-2 mt-1.5">
                {categories
                  .filter((c) => c.is_active || c.id === editingEvent?.category_id)
                  .map((cat) => (
                    <button
                      type="button"
                      key={cat.id}
                      onClick={() => setCategoryId(cat.id)}
                      aria-pressed={categoryId === cat.id}
                      className={`min-h-11 px-3.5 py-2 rounded-full text-xs font-semibold transition cursor-pointer ${
                        categoryId === cat.id
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'bg-white border border-slate-200 text-slate-700'
                      }`}
                    >
                      {cat.icon} {lang === 'kz' ? cat.name_kz : cat.name_ru}
                    </button>
                  ))}
              </div>
              {errors.category && <p role="alert" className="mt-1 text-xs text-red-600">{errors.category}</p>}
            </div>

            <div>
              <label className="text-sm font-semibold text-slate-800" htmlFor="ev-desc">
                {t.descLabel}
              </label>
              <textarea
                id="ev-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={lang === 'kz' ? 'Бағдарлама және қатысу шарттары...' : 'Расскажите о программе, спикерах и что взять с собой...'}
                className="w-full mt-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 text-sm text-slate-900 outline-none focus:border-indigo-500"
              />
              {errors.description && <p role="alert" className="mt-1 text-xs text-red-600">{errors.description}</p>}
            </div>

            <div>
              <label className="text-sm font-semibold text-slate-800" htmlFor="ev-link">{t.externalLinkLabel}</label>
              <input id="ev-link" type="url" value={externalUrl} placeholder="https://"
                onChange={(event) => setExternalUrl(event.target.value)} autoComplete="url"
                aria-invalid={!!errors.externalUrl}
                className="w-full h-12 mt-1.5 px-4 rounded-xl bg-white border border-slate-300 text-sm text-slate-900 outline-none focus:border-indigo-500" />
              {errors.externalUrl && <p role="alert" className="mt-1 text-xs text-red-600">{errors.externalUrl}</p>}
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0">
              <label className="text-sm font-semibold text-slate-800" htmlFor="ev-date">
                {t.dateLabel}
              </label>
              <input
                id="ev-date"
                type="date"
                value={date}
                onChange={(e) => {
                  if (endDate === date) setEndDate(e.target.value);
                  setDate(e.target.value);
                  setErrors({});
                }}
                className="w-full h-12 mt-1.5 px-4 rounded-xl bg-white border border-slate-300 text-sm text-slate-900 outline-none focus:border-indigo-500"
              />
              </div>
              <div className="min-w-0">
                <label className="text-sm font-semibold text-slate-800" htmlFor="ev-end-date">{t.endDateLabel}</label>
                <input id="ev-end-date" type="date" value={endDate} min={date}
                  onChange={(e) => { setEndDate(e.target.value); setErrors({}); }}
                  className="w-full h-12 mt-1.5 px-4 rounded-xl bg-white border border-slate-300 text-sm text-slate-900 outline-none focus:border-indigo-500"
                />
              </div>
            </div>
            {errors.date && <p role="alert" className="text-xs text-red-600">{errors.date}</p>}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-sm font-semibold text-slate-800" htmlFor="ev-start">
                  {t.startLabel}
                </label>
                <input
                  id="ev-start"
                  type="time"
                  value={startTime}
                  onChange={(e) => {
                    setStartTime(e.target.value);
                    setErrors({});
                  }}
                  className={`w-full h-12 mt-1.5 px-4 rounded-xl bg-white text-sm text-slate-900 outline-none ${
                    errors.startTime ? 'border-2 border-red-500' : 'border border-slate-300'
                  }`}
                />
                {errors.startTime && <p role="alert" className="mt-1 text-xs text-red-600">{errors.startTime}</p>}
              </div>
              <div>
                <label className="text-sm font-semibold text-slate-800" htmlFor="ev-end">
                  {t.endLabel}
                </label>
                <input
                  id="ev-end"
                  type="time"
                  value={endTime}
                  onChange={(e) => {
                    setEndTime(e.target.value);
                    setErrors({});
                  }}
                  className={`w-full h-12 mt-1.5 px-4 rounded-xl bg-white text-sm text-slate-900 outline-none ${
                    errors.endTime ? 'border-2 border-red-500' : 'border border-slate-300'
                  }`}
                />
                {errors.endTime && <p role="alert" className="mt-1 text-xs text-red-600">{errors.endTime}</p>}
              </div>
            </div>

            <div className="rounded-2xl bg-indigo-50 border border-indigo-100 p-3.5 text-xs text-indigo-800">
              🕒 {lang === 'kz' ? 'Барлық уақыт Астана (Asia/Almaty, UTC+5) бойынша сақталады.' : 'Все события в системе хранятся и отображаются в часовом поясе Asia/Almaty (UTC+5).'}
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <div>
              <div className="flex justify-between items-baseline">
                <label className="text-sm font-semibold text-slate-800">{t.mapLabel}</label>
                <span className="text-xs text-slate-500">Астана</span>
              </div>
              <div className="relative h-44 mt-1.5 rounded-2xl border border-slate-300 overflow-hidden">
                <AstanaLeafletMap
                  mode="picker"
                  center={[lat, lng]}
                  zoom={13}
                  pickerPosition={locationPicked ? [lat, lng] : undefined}
                  onPickLocation={(newLat, newLng) => {
                    setLat(newLat);
                    setLng(newLng);
                    setLocationPicked(true);
                    setErrors({ ...errors, location: '' });
                  }}
                  className="w-full h-full"
                />
                <span className="absolute right-2.5 top-2.5 z-10 text-[11px] bg-white/95 px-2.5 py-1 rounded-md text-slate-600 font-medium shadow-sm pointer-events-none">
                  {t.tapToPick}
                </span>
                {locationPicked && <span className="absolute left-2.5 bottom-2 z-10 text-[11px] bg-white/95 px-2.5 py-1 rounded-md text-slate-700 font-mono shadow-sm pointer-events-none">
                  {lat.toFixed(4)}, {lng.toFixed(4)}
                </span>}
              </div>
              {errors.location && (
                <p className="text-xs text-red-600 mt-1.5">⚠ {errors.location}</p>
              )}

              <div className="flex gap-1.5 overflow-x-auto no-sb mt-2 pb-1">
                {ASTANA_DISTRICTS.map((d) => (
                  <button
                    type="button"
                    key={d.id}
                    onClick={() => {
                      setLat(d.lat);
                      setLng(d.lng);
                      setLocationPicked(true);
                      setErrors({ ...errors, location: '' });
                      setDistrict(d.name_ru.split(' (')[0]);
                    }}
                    className="min-h-11 px-2.5 py-1 rounded-full bg-white border border-slate-200 text-[11px] font-medium text-slate-700 whitespace-nowrap cursor-pointer hover:border-indigo-400"
                  >
                    📍 {(lang === 'kz' ? d.name_kz : d.name_ru).split(' (')[0]}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-sm font-semibold text-slate-800" htmlFor="ev-address">
                {t.addressLabel}
              </label>
              <input
                id="ev-address"
                value={address}
                onChange={(e) => {
                  setAddress(e.target.value);
                  setErrors({ ...errors, address: '' });
                }}
                className={`w-full h-12 mt-1.5 px-4 rounded-xl bg-white text-sm text-slate-900 outline-none ${
                  errors.address ? 'border-2 border-red-500' : 'border border-slate-300'
                }`}
              />
              {errors.address && (
                <p className="text-xs text-red-600 mt-1.5">⚠ {errors.address}</p>
              )}
            </div>

            <div>
              <label className="text-sm font-semibold text-slate-800" htmlFor="ev-price">
                {t.priceLabel}
              </label>
              <div className="flex items-center gap-3 mt-1.5">
                <input
                  id="ev-price"
                  type="number"
                  min={0}
                  step="any"
                  value={priceStr}
                  onChange={(e) => {
                    setPriceStr(e.target.value);
                    setErrors({ ...errors, price: '' });
                  }}
                  className="h-12 w-32 px-4 rounded-xl bg-white border border-slate-300 text-sm text-slate-900 outline-none tabular-nums"
                />
                {priceStr.trim() && priceNum === 0 && (
                  <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-full">
                    {tm.free}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-1.5">{t.priceHint}</p>
              {errors.price && (
                <p className="text-xs text-red-600 mt-1">⚠ {errors.price}</p>
              )}
            </div>
          </>
        )}

        {step === 4 && (
          <div className="space-y-3">
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
              <EventPoster event={{ poster_url: posterUrl }} category={selectedCat}>
                <span className="absolute top-3 left-3 text-[11px] font-semibold bg-white/90 text-indigo-700 px-2.5 py-1 rounded-full">
                  {selectedCat?.icon} {lang === 'kz' ? selectedCat?.name_kz : selectedCat?.name_ru}
                </span>
              </EventPoster>
              <div className="p-4">
                <h2 className="text-lg font-extrabold text-slate-900 break-words">{title}</h2>
                <p className="text-xs text-slate-500 mt-1">
                  🕖 {formatAlmatyDateTime(startsAt, lang)} – {isSameEventDay(startsAt, endsAt) ? formatAlmatyTime(endsAt) : formatAlmatyDateTime(endsAt, lang)} (Asia/Almaty)
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  📍 {address}
                </p>
                {description && (
                  <p className="text-xs text-slate-700 mt-2.5 leading-relaxed whitespace-pre-wrap break-words">{description}</p>
                )}
                {httpsEventLink(externalUrl) && (
                  <a href={httpsEventLink(externalUrl)} target="_blank" rel="noreferrer"
                    className="tap inline-flex items-center text-sm font-semibold text-indigo-700 underline">
                    {TRANSLATIONS[lang].detail.externalLink} ↗
                  </a>
                )}
                <div className="mt-3">
                  <span
                    className={`inline-block text-xs font-bold px-3 py-1 rounded-full ${
                      priceNum === 0
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {priceNum === 0 ? `${tm.free} · 0 ₸` : `${priceNum} ₸`}
                  </span>
                </div>
              </div>
            </div>

            {changesRequireReview && (
              <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                {t.reviewWarning}
              </p>
            )}

            {duplicateStatus === 'checking' && (
              <p role="status" className="text-sm text-slate-600">
                {lang === 'kz' ? 'Ұқсас оқиғалар тексерілуде…' : 'Проверяем похожие события…'}
              </p>
            )}
            {duplicateStatus === 'error' && (
              <p role="status" className="text-sm text-amber-800">
                {lang === 'kz' ? 'Ұқсас оқиғаларды тексеру мүмкін болмады.' : 'Не удалось проверить похожие события.'}
              </p>
            )}
            {duplicates.length > 0 && (
              <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                <p className="font-semibold">{lang === 'kz' ? 'Жақын жерде осы уақытта өтетін ұқсас оқиғалар бар' : 'Похожие события рядом и в то же время'}</p>
                <ul className="mt-2 space-y-1">
                  {duplicates.map((event) => (
                    <li key={event.id}>{event.title} · {formatAlmatyDateTime(event.starts_at, lang)} · {Math.round(event.distance_m)} м</li>
                  ))}
                </ul>
              </div>
            )}

            {submitError && (
              <div role="alert" className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700 font-semibold">
                ⚠ {submitError}
              </div>
            )}
          </div>
        )}
        </div>
      </div>

      <div className="app-form-footer glass-panel px-4 pt-3 flex-none">
        <div className="max-w-2xl mx-auto">
        {step < 4 ? (
          <button
            onClick={handleNext}
            disabled={preparingPoster}
            className="tap w-full h-14 rounded-2xl bg-indigo-600 text-white font-semibold text-[15px] shadow-md shadow-indigo-200 hover:bg-indigo-700 transition cursor-pointer"
          >
            {step === 3 ? t.previewBtn : t.nextBtn}
          </button>
        ) : (
          <div className="space-y-2 sm:flex sm:gap-3 sm:space-y-0">
            {(!editingEvent || editingEvent.status === 'draft' || changesRequireReview) && <button
              onClick={() => void handleFinalSave(true)}
              disabled={saving || duplicateStatus === 'checking'}
              className="tap w-full sm:flex-1 h-12 rounded-2xl bg-indigo-600 text-white font-bold text-sm shadow-md shadow-indigo-200 hover:bg-indigo-700 transition cursor-pointer"
            >
              {saving ? t.saving : t.sendModBtn}
            </button>}
            {!changesRequireReview && <button
              onClick={() => void handleFinalSave(false)}
              disabled={saving || duplicateStatus === 'checking'}
              className="tap w-full sm:flex-1 h-11 sm:h-12 rounded-2xl border border-slate-300 bg-white text-slate-700 font-semibold text-sm hover:bg-slate-50 transition cursor-pointer"
            >
              {saving ? t.saving : editingEvent?.status === 'published' ? t.saveChanges : t.saveDraftBtn}
            </button>}
          </div>
        )}
        </div>
      </div>
    </div>
  );
};
