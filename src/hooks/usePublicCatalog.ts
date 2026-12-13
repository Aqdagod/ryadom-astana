import { useEffect, useState } from 'react';
import { apiClient } from '../services/apiClient';
import type { EventFilters, GeoPoint, MapBounds, PublicEvent } from '../types/database';
import { useOnlineStatus } from './usePWA';

const CACHE_KEY = 'ryadom.public-catalog.v1';

export type CatalogStatus = 'loading' | 'ready' | 'cached' | 'offline' | 'error';

function readCache(): PublicEvent[] | null {
  try {
    const cached: unknown = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null');
    if (Array.isArray(cached) && cached.every((event) =>
      event?.status === 'published' && typeof event.id === 'string' &&
      typeof event.ends_at === 'string' && event.author?.id && event.category?.id
    )) return cached;
  } catch {
  }
  return null;
}

function writeCache(events: PublicEvent[]) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(events.map(({ distanceKm: _distance, ...event }) => event)));
  } catch {
  }
}

export function usePublicCatalog(
  bounds: MapBounds | undefined,
  filters: EventFilters,
  position: GeoPoint | null,
  version: number,
) {
  const online = useOnlineStatus();
  const [events, setEvents] = useState(readCache);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(true);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!online || !bounds) return;
    const controller = new AbortController();
    setRefreshing(true);
    setFailed(false);
    const timer = window.setTimeout(async () => {
      const response = await apiClient.searchPublicEvents({ bounds, filters, position, signal: controller.signal });
      if (controller.signal.aborted) return;
      if (response.data) {
        setEvents(response.data);
        writeCache(response.data);
      }
      setFailed(Boolean(response.error));
      setRefreshing(false);
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [online, bounds, filters, position, version, retry]);

  let status: CatalogStatus = 'ready';
  if (!online) status = events === null ? 'offline' : 'cached';
  else if (failed) status = 'error';
  else if (refreshing) status = events === null ? 'loading' : 'cached';

  return {
    events: events?.filter((event) => Date.parse(event.ends_at) > Date.now()) ?? [],
    status,
    retry: () => setRetry((value) => value + 1),
  };
}
