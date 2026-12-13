import type { ApiError, ApiErrorCode } from '../types/database';
import type { Lang } from './translations';

const kazakhErrors: Record<ApiErrorCode, string> = {
  EMPTY_LIST: 'Ештеңе табылмады.',
  NO_GEO: 'Геопозиция қолжетімсіз.',
  VALIDATION_FAILED: 'Енгізілген деректерді тексеріңіз.',
  INVALID_FILTER: 'Сүзгі параметрлерін тексеріңіз.',
  UNAUTHORIZED: 'Жалғастыру үшін Telegram арқылы кіріңіз.',
  SESSION_EXPIRED: 'Telegram арқылы қайта кіріңіз.',
  FORBIDDEN: 'Құқықтарыңыз жеткіліксіз.',
  USER_DEACTIVATED: 'Аккаунт бұғатталған.',
  NOT_FOUND: 'Жазба табылмады.',
  DUPLICATE_ENTRY: 'Мұндай жазба бар.',
  CONCURRENCY_CONFLICT: 'Жазба өзгертілген. Бетті жаңартыңыз.',
  INVALID_FILE: 'Көлемі 5 МБ-қа дейінгі JPG, PNG және WebP файлдары қабылданады.',
  INVALID_STATUS_TRANSITION: 'Оқиғаның осы күйінде бұл әрекет қолжетімсіз.',
  CANNOT_DEACTIVATE_SELF: 'Өз аккаунтыңызды бұғаттай алмайсыз.',
  RATE_LIMIT_EXCEEDED: 'Сұраулар тым көп. Кейінірек қайталаңыз.',
  SERVICE_UNAVAILABLE: 'Қызмет уақытша қолжетімсіз.',
  INTERNAL_ERROR: 'Қате орын алды. Кейінірек қайталаңыз.',
};

export function apiErrorText(error: ApiError, lang: Lang) {
  return lang === 'kz' ? kazakhErrors[error.code] : error.message;
}
