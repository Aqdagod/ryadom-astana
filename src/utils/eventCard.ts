import type { Event, EventDraftInput } from '../types/database';
import { getAlmatyDateParts } from './time';

export const DESCRIPTION_LIMIT = 4000;
export const REPORT_COMMENT_LIMIT = 1000;

export function httpsEventLink(value?: string): string | undefined {
  const clean = value?.trim();
  if (!clean || clean.length > 2048 || /[\s\\]/.test(clean)) return undefined;
  try {
    const url = new URL(clean);
    const validHost = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]*[a-z0-9])?$/i;
    if (url.protocol === 'https:' && !url.username && !url.password && validHost.test(url.hostname) && url.href.length <= 2048) {
      return url.href;
    }
  } catch {
  }
}

export function requiresEventReview(
  event: Event | null | undefined,
  update: Pick<EventDraftInput, 'starts_at' | 'ends_at' | 'lat' | 'lng' | 'address' | 'category_id'>,
): boolean {
  return !!event && event.status === 'published' && (
    Date.parse(event.starts_at) !== Date.parse(update.starts_at) ||
    Date.parse(event.ends_at) !== Date.parse(update.ends_at) ||
    event.lat !== update.lat || event.lng !== update.lng ||
    event.address !== update.address.trim() || event.category_id !== update.category_id
  );
}

export function isSameEventDay(startsAt: string, endsAt: string): boolean {
  return getAlmatyDateParts(startsAt).dateKey === getAlmatyDateParts(endsAt).dateKey;
}

export function publicEventLink(id: string): string {
  const url = new URL(window.location.pathname, window.location.origin);
  url.searchParams.set('event', id);
  return url.href;
}

export function linkedEventId(): string | null {
  const id = new URL(window.location.href).searchParams.get('event');
  return id && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id) ? id.toLowerCase() : null;
}
