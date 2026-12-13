import { useEffect, useEffectEvent, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MarkerClusterGroup } from 'leaflet.markercluster';
import { LocateFixed, Minus, Plus } from 'lucide-react';
import type { Category, Event, GeoPoint, MapViewport } from '../types/database';
import { ASTANA_CENTER, isEventLiveNow, isWithinAstana } from '../utils/time';

interface AstanaLeafletMapProps {
  mode: 'main' | 'mini' | 'picker';
  events?: Event[];
  categories?: Category[];
  selectedEventId?: string | null;
  onSelectEvent?: (eventId: string) => void;
  center?: GeoPoint;
  zoom?: number;
  userPosition?: GeoPoint | null;
  focusPosition?: GeoPoint | null;
  onViewportChange?: (viewport: MapViewport) => void;
  onLocate?: () => void;
  locating?: boolean;
  locateLabel?: string;
  zoomInLabel?: string;
  zoomOutLabel?: string;
  pickerPosition?: GeoPoint;
  onPickLocation?: (lat: number, lng: number) => void;
  className?: string;
}

let tilesBeforeWorker: Set<string> | undefined;

function cacheTileAfterWorkerStarts({ tile }: L.TileEvent) {
  const worker = navigator.serviceWorker;
  if (!worker || worker.controller || !(tile instanceof HTMLImageElement)) return;

  if (!tilesBeforeWorker) {
    const urls = new Set<string>();
    tilesBeforeWorker = urls;
    worker.addEventListener('controllerchange', () => {
      tilesBeforeWorker = undefined;
      if (!worker.controller || !navigator.onLine) return;
      for (const url of urls) void fetch(url, { mode: 'no-cors' }).catch(() => {});
    }, { once: true });
  }
  if (tilesBeforeWorker.size < 32) tilesBeforeWorker.add(tile.src);
}

function pinIcon(emoji: string, color: string, live = false, selected = false) {
  const container = document.createElement('div');
  container.className = 'map-pin' + (live ? ' map-pin-live' : '') + (selected ? ' map-pin-selected' : '');
  container.style.setProperty('--pin-accent', color);
  const label = document.createElement('span');
  label.className = 'map-pin-face';
  label.setAttribute('aria-hidden', 'true');
  label.textContent = emoji;
  container.append(label);
  return L.divIcon({ className: 'map-pin-marker', iconSize: [44, 48], iconAnchor: [22, 46], html: container });
}

function clusterIcon(cluster: { getChildCount: () => number }) {
  const count = cluster.getChildCount();
  const label = document.createElement('span');
  label.className = 'map-cluster-face';
  label.textContent = String(count);
  return L.divIcon({
    className: 'map-cluster' + (count >= 10 ? ' map-cluster-large' : ''),
    iconSize: [48, 48],
    iconAnchor: [24, 24],
    html: label,
  });
}

export function AstanaLeafletMap({
  mode, events = [], categories = [], selectedEventId, onSelectEvent,
  center = ASTANA_CENTER, zoom = mode === 'main' ? (window.matchMedia('(max-width: 1023px)').matches ? 12 : 13) : 14,
  userPosition, focusPosition, onViewportChange,
  pickerPosition, onPickLocation, onLocate, locating, locateLabel, zoomInLabel, zoomOutLabel, className = 'w-full h-full',
}: AstanaLeafletMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map>(null);
  const clustersRef = useRef<MarkerClusterGroup>(null);
  const detailLayerRef = useRef<L.LayerGroup>(null);
  const locationLayerRef = useRef<L.LayerGroup>(null);
  const markersRef = useRef(new Map<string, { marker: L.Marker; iconKey: string }>());
  const select = useEffectEvent((id: string) => onSelectEvent?.(id));
  const changeViewport = useEffectEvent((map: L.Map) => {
    const size = map.getSize();
    if (mode !== 'main' || !onViewportChange || !size.x || !size.y || !containerRef.current?.clientWidth) return;
    const bounds = map.getBounds();
    const point = map.getCenter();
    const west = Math.max(-180, bounds.getWest());
    const east = Math.min(180, bounds.getEast());
    if (west >= east) return;
    onViewportChange({
      center: [point.lat, point.lng],
      zoom: map.getZoom(),
      bounds: [west, bounds.getSouth(), east, bounds.getNorth()],
    });
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const map = L.map(container, {
      center,
      zoom,
      minZoom: 8,
      zoomControl: false,
      attributionControl: mode === 'main',
      dragging: mode !== 'mini',
      scrollWheelZoom: mode !== 'mini',
      maxBounds: [[-85, -180], [85, 180]],
    });
    mapRef.current = map;
    const tiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap',
      maxZoom: 18,
      noWrap: true,
    });
    if (mode === 'main') tiles.on('tileloadstart', cacheTileAfterWorkerStarts);
    tiles.addTo(map);

    if (mode === 'main') {
      clustersRef.current = new MarkerClusterGroup({
        maxClusterRadius: 54,
        animate: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        showCoverageOnHover: false,
        iconCreateFunction: clusterIcon,
      });
      map.addLayer(clustersRef.current as unknown as L.Layer);
    } else {
      detailLayerRef.current = L.layerGroup().addTo(map);
    }
    locationLayerRef.current = L.layerGroup().addTo(map);

    const publish = () => changeViewport(map);
    map.on('moveend', publish);
    const resizeObserver = new ResizeObserver(() => {
      if (!container.clientWidth || !container.clientHeight) return;
      map.invalidateSize({ animate: false });
      publish();
    });
    resizeObserver.observe(container);
    publish();

    return () => {
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
      clustersRef.current = null;
      detailLayerRef.current = null;
      locationLayerRef.current = null;
      markersRef.current.clear();
    };
  }, [mode]);

  useEffect(() => {
    if (mode === 'mini') mapRef.current?.setView(center, zoom, { animate: false });
  }, [center, zoom, mode]);

  useEffect(() => {
    const map = mapRef.current;
    if (mode === 'main' && focusPosition && map?.getSize().x) {
      map.setView(focusPosition, Math.max(map.getZoom(), 13), {
        animate: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      });
    }
  }, [mode, focusPosition]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || mode !== 'picker' || !onPickLocation) return;
    const handleClick = ({ latlng }: L.LeafletMouseEvent) =>
      onPickLocation(Number(latlng.lat.toFixed(5)), Number(latlng.lng.toFixed(5)));
    map.on('click', handleClick);
    return () => { map.off('click', handleClick); };
  }, [mode, onPickLocation]);

  useEffect(() => {
    const layer = detailLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    const position = mode === 'picker' ? pickerPosition : center;
    if (!position) return;
    const color = mode === 'picker' && !isWithinAstana(...position) ? '#EF4444' : '#4F46E5';
    L.marker(position, { icon: pinIcon('📍', color) }).addTo(layer);
  }, [mode, center, pickerPosition]);

  useEffect(() => {
    const clusters = clustersRef.current;
    if (!clusters) return;

    const markers = markersRef.current;
    const positions = new Map(events.map((event) => [event.id, event]));
    const removed: L.Marker[] = [];
    for (const [id, entry] of markers) {
      const event = positions.get(id);
      const position = entry.marker.getLatLng();
      if (!event || position.lat !== event.lat || position.lng !== event.lng) {
        removed.push(entry.marker);
        markers.delete(id);
      }
    }
    if (removed.length) clusters.removeLayers(removed);

    const added: L.Marker[] = [];
    const categoryById = new Map(categories.map((category) => [category.id, category]));
    for (const event of events) {
      const category = categoryById.get(event.category_id);
      const live = isEventLiveNow(event.starts_at, event.ends_at);
      const selected = selectedEventId === event.id;
      const color = category?.color || '#4F46E5';
      const emoji = category?.icon || '📍';
      const iconKey = [emoji, color, live, selected].join('|');
      const existing = markers.get(event.id);
      if (existing?.iconKey === iconKey) continue;

      const icon = pinIcon(emoji, color, live, selected);
      if (existing) {
        existing.marker.setIcon(icon);
        existing.marker.setZIndexOffset(selected ? 500 : 0);
        existing.iconKey = iconKey;
      } else {
        const marker = L.marker([event.lat, event.lng], {
          icon, title: event.title, alt: event.title, zIndexOffset: selected ? 500 : 0,
        });
        marker.on('click', () => {
          select(event.id);
          const map = mapRef.current;
          if (map && map.getSize().y > 360 && window.matchMedia('(max-width: 1023px)').matches) {
            map.panInside(marker.getLatLng(), {
              paddingTopLeft: [55, 148],
              paddingBottomRight: [55, 165],
              animate: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
            });
          }
        });
        markers.set(event.id, { marker, iconKey });
        added.push(marker);
      }
    }
    if (added.length) clusters.addLayers(added);
  }, [events, categories, selectedEventId, mode]);

  useEffect(() => {
    const layer = locationLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (mode !== 'main' || !userPosition) return;

    const dot = document.createElement('div');
    dot.className = 'w-[18px] h-[18px] rounded-full bg-indigo-600 border-[3px] border-white ring-4 ring-indigo-600/30';
    L.marker(userPosition, {
      icon: L.divIcon({ className: 'leaflet-div-icon', iconSize: [18, 18], iconAnchor: [9, 9], html: dot }),
      interactive: false,
      zIndexOffset: 1000,
    }).addTo(layer);
  }, [mode, userPosition]);

  return (
    <div className={'relative ' + className}>
      <div ref={containerRef} className={'absolute inset-0' + (mode === 'main' ? ' city-map' : '')} />
      {mode === 'main' && (
        <div className="map-controls">
          <div className="glass-panel map-zoom">
            <button className="tap" type="button" onClick={() => mapRef.current?.zoomIn()} aria-label={zoomInLabel}>
              <Plus size={20} />
            </button>
            <button className="tap" type="button" onClick={() => mapRef.current?.zoomOut()} aria-label={zoomOutLabel}>
              <Minus size={20} />
            </button>
          </div>
          {onLocate && (
            <button type="button" onClick={onLocate} disabled={locating} aria-busy={locating}
              aria-label={locateLabel} title={locateLabel} className="tap glass-panel map-locate">
              <LocateFixed size={20} className={locating ? 'animate-pulse' : undefined} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
