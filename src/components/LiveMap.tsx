import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { Incident, RouteEstimate } from '../types/pulse';
import { DISCIPLINE_META, getDisciplineHex, getPriorityHex } from '../lib/theme';
import { formatAlertTitle, resolveApproxCoords } from '../lib/geo';
import {
  createBaseTileLayer,
  ensureLeafletZoomGuard,
  getBaseTileUrl,
  safeRemoveLeafletMap,
} from '../lib/leafletSafe';

interface LiveMapProps {
  incidents: Incident[];
  selectedIncidentId: string | null;
  onSelectIncident?: (incident: Incident) => void;
  onOpenDetails?: (incident: Incident) => void;
  isDark: boolean;
  radiusKm?: number;
  centerLat?: number;
  centerLon?: number;
  route?: RouteEstimate | null;
  className?: string;
  compact?: boolean;
}

export function LiveMap({
  incidents,
  selectedIncidentId,
  onSelectIncident,
  onOpenDetails,
  isDark,
  radiusKm = 0,
  centerLat = 52.0907,
  centerLon = 5.1214,
  route = null,
  className = '',
  compact = false,
}: LiveMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const osmLayerRef = useRef<L.TileLayer | null>(null);
  const onSelectRef = useRef(onSelectIncident);
  onSelectRef.current = onSelectIncident;
  const onOpenDetailsRef = useRef(onOpenDetails);
  onOpenDetailsRef.current = onOpenDetails;

  // Initialize Leaflet map once
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;
    ensureLeafletZoomGuard();

    const map = L.map(el, {
      center: [52.1326, 5.2913],
      zoom: compact ? 11 : 7,
      zoomControl: !compact,
      attributionControl: true,
    });

    const osmPane = map.createPane('osmBase');
    osmPane.style.zIndex = '200';

    const osmLayer = createBaseTileLayer(isDark, { pane: 'osmBase' }).addTo(map);

    osmLayerRef.current = osmLayer;
    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const safeInvalidate = (forceRedraw = false) => {
      if (mapRef.current !== map) return;
      try {
        map.invalidateSize({ animate: false, pan: false, debounceMoveend: true });
        if (forceRedraw) {
          osmLayer.redraw();
        }
      } catch {
        // Ignore if unmounted
      }
    };

    const obs =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => safeInvalidate(false))
        : null;
    if (obs) obs.observe(el);

    // Staggered settle passes so tiles always fill the frame after tab switches or collapse transitions
    const rafId = window.requestAnimationFrame(() => safeInvalidate(false));
    const settle1 = window.setTimeout(() => safeInvalidate(true), 180);
    const settle2 = window.setTimeout(() => safeInvalidate(true), 600);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(settle1);
      window.clearTimeout(settle2);
      if (obs) obs.disconnect();
      mapRef.current = null;
      layerGroupRef.current = null;
      osmLayerRef.current = null;
      safeRemoveLeafletMap(map);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compact]);

  // Swap basemap seamlessly between light Voyager and native Dark Matter tiles
  useEffect(() => {
    const layer = osmLayerRef.current;
    if (!layer) return;
    layer.setUrl(getBaseTileUrl(isDark));
  }, [isDark]);

  // Draw markers, radius ring, and optional Rit-HUD route
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    // Radius circle (Filters)
    if (
      !route &&
      radiusKm > 0 &&
      Number.isFinite(centerLat) &&
      Number.isFinite(centerLon)
    ) {
      L.circle([centerLat, centerLon], {
        radius: radiusKm * 1000,
        color: isDark ? '#D8DCE2' : '#262B31',
        weight: 1.5,
        dashArray: '6 5',
        fillColor: isDark ? '#D8DCE2' : '#262B31',
        fillOpacity: 0.06,
      }).addTo(group);
    }

    // Rit-HUD Route Mode
    if (
      route &&
      Number.isFinite(route.station.lat) &&
      Number.isFinite(route.station.lon) &&
      Number.isFinite(route.targetLat) &&
      Number.isFinite(route.targetLon)
    ) {
      const lineColor = isDark ? '#F87171' : '#C81E1E';
      const validCoords = Array.isArray(route.coordinates)
        ? route.coordinates.filter(
            (pt) => Array.isArray(pt) && Number.isFinite(pt[0]) && Number.isFinite(pt[1])
          )
        : [];
      if (validCoords.length >= 2) {
        L.polyline(validCoords, {
          color: lineColor,
          weight: 4,
          opacity: 0.92,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(group);
      } else {
        L.polyline(
          [
            [route.station.lat, route.station.lon],
            [route.targetLat, route.targetLon],
          ],
          {
            color: lineColor,
            weight: 3,
            dashArray: '8 6',
            opacity: 0.85,
          }
        ).addTo(group);
      }

      // Station departure marker
      L.circleMarker([route.station.lat, route.station.lon], {
        radius: 8,
        color: isDark ? '#F1F2F4' : '#181A1F',
        weight: 2.5,
        fillColor: isDark ? '#191C21' : '#FFFFFF',
        fillOpacity: 1,
      })
        .bindTooltip(`Vertrek: ${route.station.name}`, { direction: 'top', offset: [0, -8] })
        .addTo(group);

      // Incident target ring
      L.circleMarker([route.targetLat, route.targetLon], {
        radius: 15,
        color: lineColor,
        weight: 1.5,
        fillColor: lineColor,
        fillOpacity: 0.16,
      }).addTo(group);
      L.circleMarker([route.targetLat, route.targetLon], {
        radius: 7,
        color: '#FFFFFF',
        weight: 2,
        fillColor: lineColor,
        fillOpacity: 1,
      }).addTo(group);

      try {
        const size = map.getSize();
        const bounds = L.latLngBounds([
          [route.station.lat, route.station.lon],
          [route.targetLat, route.targetLon],
        ]);
        if (bounds.isValid() && size.x > 0 && size.y > 0) {
          map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15, animate: false });
        }
      } catch {
        // Ignore bounds fit error if map container is still sizing
      }
      return;
    }

    // Normal Monitor markers
    let selectedCoords: [number, number] | null = null;
    for (const inc of incidents) {
      const coords = resolveApproxCoords(inc);
      if (!coords || !Number.isFinite(coords[0]) || !Number.isFinite(coords[1])) continue;

      const isSelected = inc.incidentId === selectedIncidentId;
      const color = inc.priority === 1
        ? getPriorityHex(1, isDark)
        : getDisciplineHex(inc.discipline, isDark);

      if (isSelected) {
        selectedCoords = coords;
        L.circleMarker(coords, {
          radius: 15,
          color,
          weight: 1.5,
          fillColor: color,
          fillOpacity: 0.2,
        }).addTo(group);
      }

      const marker = L.circleMarker(coords, {
        radius: isSelected ? 8 : inc.priority === 1 ? 6.5 : 5,
        color: isDark ? '#111317' : '#FFFFFF',
        weight: isSelected ? 2.5 : 1.5,
        fillColor: color,
        fillOpacity: isSelected ? 1 : 0.88,
      });

      const metaLabel = inc.subLabel || DISCIPLINE_META[inc.discipline]?.label || 'Overig';
      const cityDisplay =
        inc.city && !['nederland', 'onbekend'].includes(inc.city.trim().toLowerCase())
          ? inc.city
          : '';
      const titleText = cityDisplay || (inc.region && inc.region !== 'Nederland' ? inc.region : '');
      const popupContainer = document.createElement('div');
      popupContainer.style.minWidth = '175px';
      popupContainer.style.fontFamily = 'Plus Jakarta Sans, sans-serif';
      const kicker = document.createElement('div');
      kicker.textContent = `${inc.priorityCode || 'P?'} · ${metaLabel}`;
      kicker.style.fontSize = '11px';
      kicker.style.fontWeight = '700';
      kicker.style.color = color;
      popupContainer.appendChild(kicker);

      const summary = document.createElement('div');
      summary.textContent = formatAlertTitle(inc.title || inc.readableSummary || 'P2000 melding', inc.street, inc.city);
      summary.style.fontSize = '12px';
      summary.style.marginTop = '3px';
      summary.style.lineHeight = '1.35';
      popupContainer.appendChild(summary);

      const loc = document.createElement('div');
      loc.textContent = [inc.street, titleText, inc.timeDisplay].filter(Boolean).join(' · ') || 'Adres onbekend';
      loc.style.fontSize = '11px';
      loc.style.opacity = '0.72';
      loc.style.marginTop = '4px';
      popupContainer.appendChild(loc);

      if (onOpenDetailsRef.current) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = 'Bekijk melding →';
        btn.style.marginTop = '8px';
        btn.style.width = '100%';
        btn.style.padding = '6px 10px';
        btn.style.borderRadius = '8px';
        btn.style.border = 'none';
        btn.style.cursor = 'pointer';
        btn.style.fontSize = '11px';
        btn.style.fontWeight = '700';
        btn.style.backgroundColor = isDark ? '#F1F2F4' : '#181A1F';
        btn.style.color = isDark ? '#111317' : '#FFFFFF';
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          onOpenDetailsRef.current?.(inc);
        });
        popupContainer.appendChild(btn);
      }

      marker.bindPopup(popupContainer);
      marker.on('click', () => {
        if (onSelectRef.current) onSelectRef.current(inc);
      });
      marker.addTo(group);
    }

    if (selectedCoords && Number.isFinite(selectedCoords[0]) && Number.isFinite(selectedCoords[1])) {
      try {
        const size = map.getSize();
        const currentZoom = Number.isFinite(map.getZoom()) ? map.getZoom() : 11;
        const targetZoom = Math.max(currentZoom, 11);
        if (size.x > 0 && size.y > 0) {
          map.flyTo(selectedCoords, targetZoom, { duration: 0.45 });
        } else {
          // On mobile list view the map container is hidden (0x0); flyTo computes NaN and crashes Leaflet
          map.setView(selectedCoords, targetZoom, { animate: false });
        }
      } catch {
        // Ignore transient map animation errors while container resizes or unmounts
      }
    }
  }, [incidents, selectedIncidentId, isDark, radiusKm, centerLat, centerLon, route]);

  return (
    <div
      ref={containerRef}
      className={`p112-map-tiles w-full h-full ${className}`}
      aria-label="Interactieve kaart van Nederland met actuele meldingen"
    />
  );
}
