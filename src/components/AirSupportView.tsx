import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  createBaseTileLayer,
  ensureLeafletZoomGuard,
  getBaseTileUrl,
  safeRemoveLeafletMap,
} from '../lib/leafletSafe';
import {
  Bell,
  BellOff,
  Bookmark,
  BookmarkCheck,
  MapPin,
  Navigation,
  Radar,
  RefreshCw,
  Route as RouteIcon,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AirSupportAircraft, AirSupportPrefs, Incident, PushPrefs } from '../types/pulse';
import {
  DISCIPLINE_META,
  formatRelativeNl,
  getDisciplineHex,
  getPriorityHex,
} from '../lib/theme';
import {
  AIR_SUPPORT_BASES,
  buildGoogleMapsUrl,
  displayAddress,
  formatAlertTitle,
  getAircraftHomeBase,
  getSecondarySummary,
  hasKnownAddress,
  haversineKm,
} from '../lib/geo';

interface AirSupportViewProps {
  incidents: Incident[];
  aircraft: AirSupportAircraft[];
  tracks: Record<string, [number, number][]>;
  sourceName: string;
  loadingAircraft: boolean;
  aircraftError: string | null;
  lastAircraftAt: number | null;
  onRefreshAircraft: () => void;
  pushPrefs: PushPrefs;
  onTogglePushEnabled: () => void;
  onTogglePushSound: () => void;
  prefs: AirSupportPrefs;
  onToggleDepartureAlerts: () => void;
  onToggleProximityAlerts: () => void;
  userLocation: [number, number] | null;
  locationError: string | null;
  favoriteIds: Set<string>;
  onToggleFavorite: (incident: Incident) => void;
  onOpenRitHud: (incident: Incident) => void;
  isDark: boolean;
}

function getAircraftColor(role: AirSupportAircraft['role'], isDark: boolean): string {
  if (role === 'police') return isDark ? '#93C5FD' : '#1D4ED8';
  return isDark ? '#5EEAD4' : '#0F766E';
}

function escapeAttr(val: string): string {
  return val.replace(/[^a-zA-Z0-9#\-(),.\s]/g, '');
}

export function AirSupportView({
  incidents,
  aircraft,
  tracks,
  sourceName,
  loadingAircraft,
  aircraftError,
  lastAircraftAt,
  onRefreshAircraft,
  pushPrefs,
  onTogglePushEnabled,
  onTogglePushSound,
  prefs,
  onToggleDepartureAlerts,
  onToggleProximityAlerts,
  userLocation,
  locationError,
  favoriteIds,
  onToggleFavorite,
  onOpenRitHud,
  isDark,
}: AirSupportViewProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseTileRef = useRef<L.TileLayer | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const [selectedHex, setSelectedHex] = useState<string | null>(null);
  const [pushModalOpen, setPushModalOpen] = useState(false);

  const activeAirSwitches =
    (prefs.departureAlerts ? 1 : 0) + (prefs.proximityAlerts ? 1 : 0);
  const effectiveAirCount = pushPrefs.enabled ? activeAirSwitches : 0;

  useEffect(() => {
    if (!pushModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPushModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pushModalOpen]);

  const nowMillis = useMemo(() => Date.now(), [incidents, lastAircraftAt]);

  // Initialize Leaflet map centered on NL
  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el || mapRef.current) return;
    ensureLeafletZoomGuard();
    const map = L.map(el, {
      center: [52.1326, 5.2913],
      zoom: 7,
      zoomControl: true,
      attributionControl: true,
    });

    const osmPane = map.createPane('osmBase');
    osmPane.style.zIndex = '200';
    const baseLayer = createBaseTileLayer(isDark, { pane: 'osmBase' }).addTo(map);
    baseTileRef.current = baseLayer;

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const safeInvalidate = (forceRedraw = false) => {
      if (mapRef.current !== map) return;
      try {
        map.invalidateSize({ animate: false, pan: false, debounceMoveend: true });
        if (forceRedraw) baseLayer.redraw();
      } catch {
        // Ignore if unmounted
      }
    };

    const obs =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => safeInvalidate(false))
        : null;
    if (obs) obs.observe(el);

    const rafId = window.requestAnimationFrame(() => safeInvalidate(false));
    const settle1 = window.setTimeout(() => safeInvalidate(true), 180);
    const settle2 = window.setTimeout(() => safeInvalidate(true), 600);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(settle1);
      window.clearTimeout(settle2);
      if (obs) obs.disconnect();
      mapRef.current = null;
      baseTileRef.current = null;
      layerGroupRef.current = null;
      safeRemoveLeafletMap(map);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Swap basemap seamlessly between light Voyager and native Dark Matter tiles
  useEffect(() => {
    const layer = baseTileRef.current;
    if (!layer) return;
    layer.setUrl(getBaseTileUrl(isDark));
  }, [isDark]);

  // Draw standplaatsen, 5 km user circle, flight tracks & live helicopters
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    // 1. User 5 km proximity circle
    if (prefs.proximityAlerts && userLocation) {
      L.circle(userLocation, {
        radius: 5000,
        color: isDark ? '#5EEAD4' : '#0F766E',
        weight: 2,
        dashArray: '6 5',
        fillColor: isDark ? '#5EEAD4' : '#0F766E',
        fillOpacity: 0.08,
      }).addTo(group);

      const userMarker = L.circleMarker(userLocation, {
        radius: 6,
        color: '#FFFFFF',
        weight: 2,
        fillColor: isDark ? '#5EEAD4' : '#0F766E',
        fillOpacity: 1,
      });
      userMarker.bindTooltip('Jouw locatie (5 km radar)', { direction: 'top', offset: [0, -6] });
      userMarker.addTo(group);
    }

    // 2. 6 Standplaatsen
    for (const base of AIR_SUPPORT_BASES) {
      const baseColor = base.role === 'police'
        ? (isDark ? '#93C5FD' : '#1D4ED8')
        : (isDark ? '#5EEAD4' : '#0F766E');
      const icon = L.divIcon({
        className: '',
        html: `<div style="width:24px;height:24px;border-radius:7px;background:${isDark ? '#191C21' : '#FFFFFF'};border:2px solid ${escapeAttr(baseColor)};display:flex;align-items:center;justify-content:center;font-size:8px;font-weight:800;color:${escapeAttr(baseColor)};box-shadow:0 2px 6px rgba(0,0,0,0.28);letter-spacing:-0.02em;">H</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      const marker = L.marker([base.lat, base.lon], { icon });
      const popupEl = document.createElement('div');
      const titleEl = document.createElement('div');
      titleEl.textContent = base.name;
      titleEl.style.fontWeight = '700';
      titleEl.style.fontSize = '12px';
      const subEl = document.createElement('div');
      subEl.textContent = `Standplaats · ${base.location}`;
      subEl.style.fontSize = '11px';
      subEl.style.opacity = '0.78';
      popupEl.appendChild(titleEl);
      popupEl.appendChild(subEl);
      marker.bindPopup(popupEl);
      marker.addTo(group);
    }

    // 3. Thuisbasis dashed lines & flight tracks (polylines)
    for (const ac of aircraft) {
      if (!Number.isFinite(ac.lat) || !Number.isFinite(ac.lon)) continue;
      const acColor = getAircraftColor(ac.role, isDark);
      const isSelected = ac.hex === selectedHex;
      const hasSelection = selectedHex !== null;

      // Dashed line from fixed home base to active (airborne) helicopter
      if (!ac.onGround) {
        const home = getAircraftHomeBase(ac);
        L.polyline(
          [
            [home.lat, home.lon],
            [ac.lat, ac.lon],
          ],
          {
            color: acColor,
            weight: isSelected ? 2.5 : 1.75,
            opacity: isSelected ? 0.9 : hasSelection ? 0.35 : 0.65,
            dashArray: '6 6',
          }
        ).addTo(group);
      }

      // Flight track trail (clearer halo + thicker line when selected)
      const trail = tracks[ac.hex];
      if (Array.isArray(trail) && trail.length >= 2) {
        if (isSelected) {
          L.polyline(trail, {
            color: isDark ? '#111317' : '#FFFFFF',
            weight: 7,
            opacity: 0.72,
            lineCap: 'round',
            lineJoin: 'round',
          }).addTo(group);
        }
        L.polyline(trail, {
          color: acColor,
          weight: isSelected ? 4.2 : 2.2,
          opacity: isSelected ? 1 : ac.onGround ? 0.35 : hasSelection ? 0.45 : 0.85,
          dashArray: ac.onGround ? '4 4' : undefined,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(group);
      }
    }

    // 4. Live helicopter markers (rotated SVG)
    for (const ac of aircraft) {
      if (!Number.isFinite(ac.lat) || !Number.isFinite(ac.lon)) continue;
      const color = getAircraftColor(ac.role, isDark);
      const home = getAircraftHomeBase(ac);
      const heading = Number.isFinite(ac.heading) ? ac.heading : 0;
      const size = ac.hex === selectedHex ? 36 : 30;
      const fill = ac.onGround ? (isDark ? '#343944' : '#D0D2CD') : color;
      const stroke = isDark ? '#111317' : '#FFFFFF';

      const svgHtml = `<div style="width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;transform:rotate(${heading}deg);filter:drop-shadow(0 2px 5px rgba(0,0,0,0.42));">
        <svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">
          <path d="M12 2L14.5 9.5L19 11V13L14.2 12.2L13.5 18L16 20V21.5L12 20.5L8 21.5V20L10.5 18L9.8 12.2L5 13V11L9.5 9.5L12 2Z" fill="${escapeAttr(fill)}" stroke="${escapeAttr(stroke)}" stroke-width="1.2" stroke-linejoin="round"/>
          <line x1="4" y1="6" x2="20" y2="14" stroke="${escapeAttr(stroke)}" stroke-width="1.2" opacity="0.65"/>
          <line x1="20" y1="6" x2="4" y2="14" stroke="${escapeAttr(stroke)}" stroke-width="1.2" opacity="0.65"/>
        </svg>
      </div>`;

      const icon = L.divIcon({
        className: '',
        html: svgHtml,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });

      const marker = L.marker([ac.lat, ac.lon], { icon, zIndexOffset: ac.onGround ? 100 : 500 });

      const popupEl = document.createElement('div');
      popupEl.style.minWidth = '165px';

      const nameEl = document.createElement('div');
      nameEl.textContent = ac.name;
      nameEl.style.fontWeight = '700';
      nameEl.style.fontSize = '13px';
      popupEl.appendChild(nameEl);

      const statusEl = document.createElement('div');
      statusEl.textContent = `${ac.onGround ? 'Op grond' : 'Vliegt'} · ${ac.registration || ac.hex.toUpperCase()}`;
      statusEl.style.fontSize = '11px';
      statusEl.style.fontWeight = '600';
      statusEl.style.marginTop = '2px';
      popupEl.appendChild(statusEl);

      const homeEl = document.createElement('div');
      homeEl.textContent = `Thuisbasis: ${home.location}`;
      homeEl.style.fontSize = '11px';
      homeEl.style.opacity = '0.88';
      homeEl.style.marginTop = '3px';
      popupEl.appendChild(homeEl);

      const statsEl = document.createElement('div');
      statsEl.textContent = `Hoogte: ${ac.altitudeMeters} m · Snelheid: ${ac.speedKmh} km/u`;
      statsEl.style.fontSize = '11px';
      statsEl.style.opacity = '0.82';
      statsEl.style.marginTop = '2px';
      popupEl.appendChild(statsEl);

      if (ac.callsign) {
        const csEl = document.createElement('div');
        csEl.textContent = `Callsign: ${ac.callsign}`;
        csEl.style.fontSize = '11px';
        csEl.style.opacity = '0.72';
        popupEl.appendChild(csEl);
      }

      marker.bindPopup(popupEl);
      marker.on('click', () => setSelectedHex(ac.hex));
      marker.addTo(group);
    }
  }, [aircraft, tracks, isDark, selectedHex, prefs.proximityAlerts, userLocation]);

  const focusAircraft = (ac: AirSupportAircraft) => {
    setSelectedHex(ac.hex);
    const map = mapRef.current;
    if (!map || !Number.isFinite(ac.lat) || !Number.isFinite(ac.lon)) return;
    try {
      const size = map.getSize();
      if (size.x > 0 && size.y > 0) {
        map.flyTo([ac.lat, ac.lon], 10, { duration: 0.45 });
      } else {
        map.setView([ac.lat, ac.lon], 10, { animate: false });
      }
    } catch {
      // Ignore transient map animation errors
    }
  };

  const flyingCount = aircraft.filter((a) => !a.onGround).length;

  return (
    <div className="pb-content-safe">
      <header className="sticky top-0 z-30 p112-surface border-b p112-border px-4 py-2.5 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[15px] font-bold tracking-tight p112-text whitespace-nowrap truncate">
            Luchtsteun
          </h1>
          <p className="text-[11px] p112-text-muted truncate">
            Traumaheli / MMT / Lifeliner & Politie Zulu
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className="text-[11px] font-semibold font-mono-data whitespace-nowrap"
            style={{ color: aircraftError ? 'var(--p112-prio1)' : 'var(--p112-live)' }}
          >
            {flyingCount} actief
          </span>
          <button
            type="button"
            onClick={() => setPushModalOpen(true)}
            aria-label={
              !pushPrefs.enabled
                ? 'Luchtsteun pushmeldingen (uitgeschakeld)'
                : `Luchtsteun pushmeldingen (${effectiveAirCount} actief)`
            }
            className="relative w-9 h-9 rounded-xl p112-surface-variant flex items-center justify-center p112-text active:scale-[0.95] transition-transform"
          >
            {pushPrefs.enabled ? (
              <Bell className="w-4 h-4" aria-hidden="true" />
            ) : (
              <BellOff className="w-4 h-4 p112-text-muted" aria-hidden="true" />
            )}
            <span
              className={`absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-bold font-mono-data flex items-center justify-center ${
                !pushPrefs.enabled
                  ? 'p112-surface border p112-border p112-text-muted'
                  : effectiveAirCount > 0
                    ? 'p112-primary-bg'
                    : 'p112-surface border p112-border p112-text-muted'
              }`}
            >
              {effectiveAirCount}
            </span>
          </button>
          <button
            type="button"
            onClick={onRefreshAircraft}
            disabled={loadingAircraft}
            aria-label="Luchtsteun radar vernieuwen"
            className="w-9 h-9 rounded-xl p112-surface-variant flex items-center justify-center p112-text active:scale-[0.95] transition-transform disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loadingAircraft ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 pt-3 space-y-3">
        {/* Live Netherlands ADS-B Map */}
        <section className="p112-surface border p112-border rounded-2xl overflow-hidden">
          <div className="h-[340px] sm:h-[400px] lg:h-[440px] relative">
            <div
              ref={mapContainerRef}
              className="p112-map-tiles w-full h-full"
              aria-label="Live kaart van Nederland met traumahelikopters, politiehelikopters en standplaatsen"
            />
          </div>
          <div className="px-3.5 py-2 border-t p112-border flex flex-wrap items-center justify-between gap-2 text-[11px] p112-text-muted">
            <span className="truncate">
              {aircraftError
                ? aircraftError
                : `ADS-B ${sourceName ? `via ${sourceName}` : 'live'} · ${aircraft.length} toestellen zichtbaar · ververst elke 20s`}
            </span>
            {lastAircraftAt && (
              <span className="font-mono-data shrink-0">
                {new Date(lastAircraftAt).toLocaleTimeString('nl-NL', {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </span>
            )}
          </div>
        </section>

        {/* Tracked Aircraft Cards */}
        {aircraft.length > 0 && (
          <section className="flex items-stretch gap-2 overflow-x-auto no-scrollbar pb-0.5">
            {aircraft.map((ac) => {
              const color = getAircraftColor(ac.role, isDark);
              const home = getAircraftHomeBase(ac);
              const dist =
                userLocation && Number.isFinite(ac.lat) && Number.isFinite(ac.lon)
                  ? haversineKm(userLocation[0], userLocation[1], ac.lat, ac.lon)
                  : null;
              return (
                <button
                  key={ac.hex}
                  type="button"
                  onClick={() => focusAircraft(ac)}
                  className={`shrink-0 min-w-[205px] max-w-[250px] text-left p112-surface border rounded-2xl p-3 transition-all active:scale-[0.98] ${
                    selectedHex === ac.hex ? 'ring-1' : ''
                  }`}
                  style={{ borderColor: selectedHex === ac.hex ? color : 'var(--p112-outline)' }}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold" style={{ color }}>
                      {ac.onGround ? 'Op grond' : 'Vliegt'}
                    </span>
                    <span className="font-mono-data p112-text-muted">
                      {ac.registration || ac.hex.toUpperCase()}
                    </span>
                  </div>
                  <p className="text-xs font-semibold p112-text mt-1 truncate">{ac.name}</p>
                  <p className="text-[11px] p112-text-muted mt-0.5 truncate">
                    Thuisbasis: {home.location}
                  </p>
                  <p className="text-[11px] font-mono-data p112-text-muted mt-0.5">
                    {ac.altitudeMeters} m · {ac.speedKmh} km/u
                    {dist !== null ? ` · ${dist.toFixed(1)} km` : ''}
                  </p>
                </button>
              );
            })}
          </section>
        )}

        {/* Air Support P2000 Alerts (exact same card UI as Monitor) */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="font-semibold p112-text truncate">
                Actuele Luchtsteun-meldingen
              </h2>
              <button
                type="button"
                onClick={() => setPushModalOpen(true)}
                className={`shrink-0 h-6 px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 border transition-colors whitespace-nowrap ${
                  !pushPrefs.enabled
                    ? 'p112-surface-variant p112-border p112-text-muted'
                    : effectiveAirCount > 0
                      ? 'p112-primary-bg border-transparent'
                      : 'p112-surface p112-border p112-text-muted'
                }`}
              >
                {pushPrefs.enabled ? (
                  <Bell className="w-3 h-3" aria-hidden="true" />
                ) : (
                  <BellOff className="w-3 h-3" aria-hidden="true" />
                )}
                <span>
                  {!pushPrefs.enabled
                    ? 'Push uit'
                    : `Push (${effectiveAirCount})`}
                </span>
              </button>
            </div>
            <span className="font-mono-data text-[11px] p112-text-muted shrink-0">
              {incidents.length} meldingen
            </span>
          </div>

          {incidents.length === 0 ? (
            <div className="p112-surface border p112-border rounded-2xl p-8 text-center">
              <p className="text-sm font-semibold p112-text">
                Geen actuele MMT-, Lifeliner- of Zulu-meldingen
              </p>
              <p className="text-xs p112-text-muted mt-1">
                Zodra er een luchtsteun-alarmering binnenkomt verschijnt deze hier.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
              {incidents.map((inc) => {
                const discColor = getDisciplineHex(inc.discipline, isDark);
                const prioColor = getPriorityHex(inc.priority, isDark);
                const discLabel = inc.subLabel || DISCIPLINE_META[inc.discipline]?.label || 'Luchtsteun';
                const niceTitle = formatAlertTitle(inc.title || inc.readableSummary, inc.street, inc.city);
                const isFav = favoriteIds.has(inc.incidentId);
                const isFresh = nowMillis - inc.incidentTimestampMillis < 25 * 60_000;
                const secondary = getSecondarySummary(niceTitle, inc.readableSummary);
                const knownAddr = hasKnownAddress(inc);
                const mapsUrl = knownAddr ? buildGoogleMapsUrl(inc) : '';

                return (
                  <article
                    key={inc.incidentId}
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenRitHud(inc)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenRitHud(inc);
                      }
                    }}
                    className="p112-surface border p112-border rounded-2xl p-3.5 cursor-pointer active:scale-[0.99] transition-transform"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0 truncate">
                        <span
                          className="font-bold whitespace-nowrap"
                          style={{ color: inc.priority === 1 ? prioColor : discColor }}
                        >
                          {inc.priorityCode}
                        </span>
                        <span className="p112-text-muted" aria-hidden="true">·</span>
                        <span className="font-semibold whitespace-nowrap" style={{ color: discColor }}>
                          {discLabel}
                        </span>
                        <span className="p112-text-muted" aria-hidden="true">·</span>
                        <span className="p112-text-muted truncate">
                          {formatRelativeNl(inc.incidentTimestampMillis, nowMillis)}
                        </span>
                      </div>
                      <span className="font-mono-data text-[11px] p112-text-muted shrink-0">
                        {inc.timeDisplay}
                      </span>
                    </div>

                    <h3 className="text-[14px] font-semibold p112-text leading-snug mt-1.5">
                      {niceTitle}
                    </h3>
                    {secondary && (
                      <p className="text-xs p112-text-muted mt-1 leading-snug">{secondary}</p>
                    )}

                    <p className="text-xs p112-text-muted mt-1.5 leading-relaxed inline-flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{displayAddress(inc)}</span>
                    </p>

                    {((Array.isArray(inc.callSigns) && inc.callSigns.length > 0) ||
                      (Array.isArray(inc.capcodes) && inc.capcodes.length > 0)) && (
                      <div className="mt-2 text-[11px] font-mono-data p112-text-muted leading-relaxed break-words">
                        {Array.isArray(inc.callSigns) && inc.callSigns.length > 0 && (
                          <span className="p112-text mr-2">{inc.callSigns.join('  ')}</span>
                        )}
                        {Array.isArray(inc.capcodes) && inc.capcodes.length > 0 && (
                          <span>
                            {inc.capcodes.slice(0, 4).join(' · ')}
                            {inc.capcodes.length > 4 ? ` +${inc.capcodes.length - 4}` : ''}
                          </span>
                        )}
                      </div>
                    )}

                    <div
                      className="mt-3 pt-2.5 border-t p112-border flex items-center justify-between gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => onOpenRitHud(inc)}
                          className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 active:scale-[0.97] transition-transform whitespace-nowrap ${
                            isFresh ? 'p112-primary-bg' : 'p112-surface-variant p112-text'
                          }`}
                        >
                          <RouteIcon className="w-3.5 h-3.5" aria-hidden="true" />
                          Rit-HUD
                        </button>
                        {knownAddr && mapsUrl ? (
                          <a
                            href={mapsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[38px] px-3 rounded-xl p112-surface-variant p112-text text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                            Open op Google Maps
                          </a>
                        ) : (
                          <button
                            type="button"
                            disabled
                            className="min-h-[38px] px-3 rounded-xl p112-surface-variant p112-text-muted text-xs font-semibold inline-flex items-center gap-1.5 opacity-55 cursor-not-allowed whitespace-nowrap"
                          >
                            <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                            Adres onbekend (Google Maps uit)
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => onToggleFavorite(inc)}
                        aria-label={isFav ? 'Verwijder uit favorieten' : 'Bewaar als favoriet'}
                        className="min-w-[40px] min-h-[38px] rounded-xl p112-surface-variant flex items-center justify-center p112-text active:scale-[0.95] transition-transform"
                      >
                        {isFav ? (
                          <BookmarkCheck className="w-4 h-4" style={{ color: 'var(--p112-live)' }} />
                        ) : (
                          <Bookmark className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Compact Luchtsteun Push Filters Modal */}
      {pushModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setPushModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="air-push-modal-title"
            className="w-full sm:max-w-md p112-surface border p112-border rounded-t-3xl sm:rounded-2xl p-5 space-y-4 shadow-2xl pb-safe"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 id="air-push-modal-title" className="text-sm font-bold p112-text">
                  Luchtsteun-meldingen
                </h3>
                <p className="text-[11px] p112-text-muted mt-0.5">
                  Beheer algemene pushmeldingen en radarfilters.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPushModalOpen(false)}
                aria-label="Sluiten"
                className="w-9 h-9 rounded-xl p112-surface-variant flex items-center justify-center p112-text"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3.5">
              {/* 1. Master Pushmeldingen */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  {pushPrefs.enabled ? (
                    <Bell className="w-4 h-4 p112-text-muted shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <BellOff className="w-4 h-4 p112-text-muted shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold p112-text">Pushmeldingen</p>
                    <p className="text-[11px] p112-text-muted leading-snug mt-0.5">
                      Algemene hoofdschakelaar voor alle meldingen en banners.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={pushPrefs.enabled}
                  aria-label="Pushmeldingen aan of uit"
                  onClick={onTogglePushEnabled}
                  className={`shrink-0 w-11 h-6 rounded-full p-0.5 transition-colors ${
                    pushPrefs.enabled
                      ? 'p112-primary-bg'
                      : 'p112-surface-variant border p112-border'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full transition-transform ${
                      pushPrefs.enabled
                        ? 'translate-x-5 bg-[var(--p112-primary-text)]'
                        : 'translate-x-0 bg-[var(--p112-text-muted)]'
                    }`}
                  />
                </button>
              </div>

              {/* 2. Vertrekmeldingen */}
              <div className="flex items-start justify-between gap-3 pt-3 border-t p112-border">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Bell className="w-4 h-4 p112-text-muted shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold p112-text">Vertrekmeldingen</p>
                    <p className="text-[11px] p112-text-muted leading-snug mt-0.5">
                      Melding zodra een helikopter opstijgt of bij een Lifeliner / MMT / Zulu P2000-melding.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs.departureAlerts}
                  aria-label="Vertrekmeldingen aan of uit"
                  disabled={!pushPrefs.enabled}
                  onClick={onToggleDepartureAlerts}
                  className={`shrink-0 w-11 h-6 rounded-full p-0.5 transition-colors disabled:opacity-45 ${
                    prefs.departureAlerts && pushPrefs.enabled
                      ? 'p112-primary-bg'
                      : 'p112-surface-variant border p112-border'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full transition-transform ${
                      prefs.departureAlerts && pushPrefs.enabled
                        ? 'translate-x-5 bg-[var(--p112-primary-text)]'
                        : 'translate-x-0 bg-[var(--p112-text-muted)]'
                    }`}
                  />
                </button>
              </div>

              {/* 3. 5 km nabijheidsmelding */}
              <div className="flex items-start justify-between gap-3 pt-3 border-t p112-border">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Radar className="w-4 h-4 p112-text-muted shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold p112-text">5 km nabijheidsmelding</p>
                    <p className="text-[11px] p112-text-muted leading-snug mt-0.5">
                      Tekent een 5 km cirkel rond je locatie (max. 1x per 15 min per toestel).
                    </p>
                    {locationError && (
                      <p className="text-[11px] mt-1" style={{ color: 'var(--p112-prio1)' }}>
                        {locationError}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs.proximityAlerts}
                  aria-label="5 km nabijheidsmelding aan of uit"
                  disabled={!pushPrefs.enabled}
                  onClick={onToggleProximityAlerts}
                  className={`shrink-0 w-11 h-6 rounded-full p-0.5 transition-colors disabled:opacity-45 ${
                    prefs.proximityAlerts && pushPrefs.enabled
                      ? 'p112-primary-bg'
                      : 'p112-surface-variant border p112-border'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full transition-transform ${
                      prefs.proximityAlerts && pushPrefs.enabled
                        ? 'translate-x-5 bg-[var(--p112-primary-text)]'
                        : 'translate-x-0 bg-[var(--p112-text-muted)]'
                    }`}
                  />
                </button>
              </div>

              {/* 4. Geluid */}
              <div className="flex items-start justify-between gap-3 pt-3 border-t p112-border">
                <div className="flex items-start gap-2.5 min-w-0">
                  {pushPrefs.sound ? (
                    <Volume2 className="w-4 h-4 p112-text-muted shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <VolumeX className="w-4 h-4 p112-text-muted shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold p112-text">Geluid</p>
                    <p className="text-[11px] p112-text-muted leading-snug mt-0.5">
                      Subtiel meldingsgeluid bij nieuwe live meldingen.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={pushPrefs.sound}
                  aria-label="Geluid bij melding aan of uit"
                  disabled={!pushPrefs.enabled}
                  onClick={onTogglePushSound}
                  className={`shrink-0 w-11 h-6 rounded-full p-0.5 transition-colors disabled:opacity-45 ${
                    pushPrefs.sound && pushPrefs.enabled
                      ? 'p112-primary-bg'
                      : 'p112-surface-variant border p112-border'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full transition-transform ${
                      pushPrefs.sound && pushPrefs.enabled
                        ? 'translate-x-5 bg-[var(--p112-primary-text)]'
                        : 'translate-x-0 bg-[var(--p112-text-muted)]'
                    }`}
                  />
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setPushModalOpen(false)}
              className="w-full min-h-[42px] rounded-xl p112-primary-bg text-xs font-semibold"
            >
              Gereed
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
