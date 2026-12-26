import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  Building2,
  Clock,
  ExternalLink,
  MapPin,
  Navigation,
  Route as RouteIcon,
} from 'lucide-react';
import { Incident, RouteEstimate } from '../types/pulse';
import {
  DISCIPLINE_META,
  formatDurationMmSs,
  formatRelativeNl,
  getDisciplineHex,
  getPriorityHex,
} from '../lib/theme';
import {
  buildGoogleMapsUrl,
  displayAddress,
  formatAlertTitle,
  getSecondarySummary,
  hasKnownAddress,
  haversineKm,
  resolveApproxCoords,
} from '../lib/geo';
import { LiveMap } from './LiveMap';
import { authFetch } from '../lib/apiFetch';
import { sanitizeHttpUrl } from '../lib/urlSafety';
import type { RiskMapFocus } from './RiskMapView';

interface NearbyRiskSite {
  siteId: string;
  name: string;
  categoryLabel: string;
  distanceMeters?: number;
  lat: number;
  lon: number;
}

export interface RitLocationResolved {
  lat: number;
  lon: number;
  riskSite?: {
    siteId: string;
    name: string;
    lat: number;
    lon: number;
    distanceMeters?: number;
  } | null;
}

interface RitHudViewProps {
  incident: Incident;
  isDark: boolean;
  isFavorite: boolean;
  onToggleFavorite: (incident: Incident) => void;
  onBack: () => void;
  onOpenRiskMap?: (focus: RiskMapFocus) => void;
  livestreamMode?: boolean;
  onLocationResolved?: (info: RitLocationResolved) => void;
}

type LoadStage = 'geocode' | 'station' | 'route' | 'done';

export function RitHudView({
  incident,
  isDark,
  isFavorite,
  onToggleFavorite,
  onBack,
  onOpenRiskMap,
  livestreamMode = false,
  onLocationResolved,
}: RitHudViewProps) {
  const [route, setRoute] = useState<RouteEstimate | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadStage, setLoadStage] = useState<LoadStage>('geocode');
  const [noCoords, setNoCoords] = useState(false);
  const [nearbyRiskSite, setNearbyRiskSite] = useState<NearbyRiskSite | null>(null);
  const [nowMillis, setNowMillis] = useState(() => Date.now());

  // Immediately scroll to top on mobile when Rit-HUD opens so it never mounts off-screen
  useEffect(() => {
    try {
      window.scrollTo(0, 0);
    } catch {
      // Ignore scroll errors in restricted WebViews
    }
  }, [incident.incidentId]);

  // 1-second tick for countdown clock
  useEffect(() => {
    const id = window.setInterval(() => setNowMillis(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Load geocoding -> Overpass station -> OSRM driving route with safe fallbacks
  useEffect(() => {
    let cancelled = false;
    const discMeta = DISCIPLINE_META[incident.discipline] ?? DISCIPLINE_META.OVERIG;

    async function computeRoute() {
      setLoading(true);
      setNoCoords(false);
      setRoute(null);
      setNearbyRiskSite(null);
      setLoadStage('geocode');

      const startedAt = Date.now();
      const ensureBriefFeedback = async () => {
        // Keep the loading screen readable for at least 350ms so users register the transition
        const remaining = 350 - (Date.now() - startedAt);
        if (remaining > 0) {
          await new Promise((r) => window.setTimeout(r, remaining));
        }
      };

      // 1. Target coordinates
      let targetLat: number | undefined =
        typeof incident.latitude === 'number' && Number.isFinite(incident.latitude)
          ? incident.latitude
          : undefined;
      let targetLon: number | undefined =
        typeof incident.longitude === 'number' && Number.isFinite(incident.longitude)
          ? incident.longitude
          : undefined;
      let approximate = !incident.exactLocation;

      if (targetLat === undefined || targetLon === undefined) {
        const query = [incident.street, incident.city].filter(Boolean).join(', ');
        if (query.length >= 3) {
          try {
            const controller = new AbortController();
            const timer = window.setTimeout(() => controller.abort(), 5000);
            const gr = await authFetch(`/api/geocode?q=${encodeURIComponent(query)}`, {
              signal: controller.signal,
            });
            window.clearTimeout(timer);
            if (gr.ok) {
              const g = (await gr.json()) as { lat: number; lon: number };
              if (Number.isFinite(g.lat) && Number.isFinite(g.lon)) {
                targetLat = g.lat;
                targetLon = g.lon;
                approximate = false;
              }
            }
          } catch {
            // Fall through to centroid
          }
        }
      }

      if (targetLat === undefined || targetLon === undefined) {
        const fallback = resolveApproxCoords(incident);
        if (!fallback || !Number.isFinite(fallback[0]) || !Number.isFinite(fallback[1])) {
          await ensureBriefFeedback();
          if (!cancelled) {
            setNoCoords(true);
            setLoadStage('done');
            setLoading(false);
          }
          return;
        }
        [targetLat, targetLon] = fallback;
        approximate = true;
      }

      if (cancelled) return;
      onLocationResolved?.({ lat: targetLat, lon: targetLon, riskSite: null });
      setLoadStage('station');

      // Check real public REV data for hazardous-substances sites within 850m (non-blocking)
      void authFetch(
        `/api/rev?action=nearby&lat=${targetLat}&lon=${targetLon}&radiusM=850`
      )
        .then(async (rr) => {
          if (!rr.ok) return;
          const rj = (await rr.json()) as { nearest?: NearbyRiskSite | null };
          if (!cancelled && rj.nearest && rj.nearest.name) {
            setNearbyRiskSite(rj.nearest);
            onLocationResolved?.({
              lat: targetLat!,
              lon: targetLon!,
              riskSite: {
                siteId: rj.nearest.siteId,
                name: rj.nearest.name,
                lat: rj.nearest.lat,
                lon: rj.nearest.lon,
                distanceMeters: rj.nearest.distanceMeters,
              },
            });
          }
        })
        .catch(() => {
          // Ignore optional REV lookup error silently
        });

      // 2. Nearest station via Overpass
      let station = {
        name:
          incident.discipline === 'BRANDWEER'
            ? `Brandweerpost ${incident.city || incident.region || 'Regio'}`
            : incident.discipline === 'AMBULANCE'
              ? `Ambulancepost ${incident.city || incident.region || 'Regio'}`
              : incident.discipline === 'POLITIE'
                ? `Politiepost ${incident.city || incident.region || 'Regio'}`
                : incident.discipline === 'KNRM'
                  ? `KNRM-station ${incident.region || 'Kust'}`
                  : `MMT-standplaats ${incident.region || 'Nederland'}`,
        lat: targetLat + 0.018,
        lon: targetLon - 0.021,
        city: incident.city || incident.region || '',
        distKm: 2.6,
      };

      try {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 5500);
        const sr = await authFetch(
          `/api/stations?lat=${targetLat}&lon=${targetLon}&discipline=${encodeURIComponent(incident.discipline)}`,
          { signal: controller.signal }
        );
        window.clearTimeout(timer);
        if (sr.ok) {
          const sj = (await sr.json()) as { station: typeof station | null };
          if (
            sj.station &&
            Number.isFinite(sj.station.lat) &&
            Number.isFinite(sj.station.lon)
          ) {
            station = sj.station;
          }
        }
      } catch {
        // Keep approximate station fallback
      }

      if (cancelled) return;
      setLoadStage('route');

      // 3. OSRM driving route
      let distanceMeters = Math.round(
        haversineKm(station.lat, station.lon, targetLat, targetLon) * 1000 * 1.28
      );
      let durationSeconds = Math.max(
        90,
        Math.round((distanceMeters / 1000 / (incident.priority === 1 ? 68 : 48)) * 3600)
      );
      let coordinates: [number, number][] = [];

      if (incident.discipline === 'TRAUMAHELI') {
        distanceMeters = Math.round(
          haversineKm(station.lat, station.lon, targetLat, targetLon) * 1000
        );
        durationSeconds = Math.max(120, Math.round((distanceMeters / 1000 / 230) * 3600));
      } else {
        try {
          const controller = new AbortController();
          const timer = window.setTimeout(() => controller.abort(), 5500);
          const rr = await authFetch(
            `/api/route?fromLat=${station.lat}&fromLon=${station.lon}&toLat=${targetLat}&toLon=${targetLon}`,
            { signal: controller.signal }
          );
          window.clearTimeout(timer);
          if (rr.ok) {
            const rj = (await rr.json()) as {
              distanceMeters: number;
              durationSeconds: number;
              coordinates: [number, number][];
            };
            if (Number.isFinite(rj.distanceMeters) && Number.isFinite(rj.durationSeconds)) {
              distanceMeters = rj.distanceMeters;
              durationSeconds =
                incident.priority === 1
                  ? Math.max(45, Math.round(rj.durationSeconds * 0.78))
                  : rj.durationSeconds;
              coordinates = Array.isArray(rj.coordinates)
                ? rj.coordinates.filter(
                    (pt) => Array.isArray(pt) && Number.isFinite(pt[0]) && Number.isFinite(pt[1])
                  )
                : [];
            }
          } else {
            approximate = true;
          }
        } catch {
          approximate = true;
        }
      }

      await ensureBriefFeedback();
      if (!cancelled) {
        const turnoutSeconds = discMeta.turnoutSeconds;
        setRoute({
          station,
          targetLat,
          targetLon,
          distanceMeters,
          durationSeconds,
          turnoutSeconds,
          totalEtaSeconds: turnoutSeconds + durationSeconds,
          coordinates,
          calculatedAt: Date.now(),
          approximate,
        });
        setLoadStage('done');
        setLoading(false);
      }
    }

    void computeRoute();
    return () => {
      cancelled = true;
    };
  }, [incident]);

  const safeDiscMeta = DISCIPLINE_META[incident.discipline] ?? DISCIPLINE_META.OVERIG;
  const discColor = getDisciplineHex(incident.discipline, isDark);
  const prioColor = getPriorityHex(incident.priority, isDark);
  const discLabel = incident.subLabel || safeDiscMeta.label;
  const accentColor = incident.priority === 1 ? prioColor : discColor;
  const niceTitle = formatAlertTitle(incident.title || incident.readableSummary, incident.street, incident.city);
  const secondarySummary = getSecondarySummary(niceTitle, incident.readableSummary);
  const knownAddr = hasKnownAddress(incident);
  const mapsUrl = knownAddr ? buildGoogleMapsUrl(incident) : '';
  const safeSourceUrl = sanitizeHttpUrl(incident.sourceUrl);

  const callSigns = Array.isArray(incident.callSigns) ? incident.callSigns : [];
  const capcodes = Array.isArray(incident.capcodes) ? incident.capcodes : [];
  const baseTimestamp = Number.isFinite(incident.incidentTimestampMillis)
    ? incident.incidentTimestampMillis
    : Date.now();
  const isRealName = (val?: string) => {
    const t = (val || '').trim().toLowerCase();
    return t.length >= 2 && t !== 'nederland' && t !== 'onbekend' && t !== 'unknown';
  };
  const sourceList = Array.from(
    new Set(
      [
        ...(Array.isArray(incident.sources) ? incident.sources : []),
        incident.sourceName || '',
      ]
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
  const rawMessages = Array.from(
    new Set(
      [
        ...(Array.isArray(incident.groupedRawMessages) ? incident.groupedRawMessages : []),
        incident.rawMessage || '',
      ]
        .map((m) => m.replace(/\s+/g, ' ').trim())
        .filter(Boolean)
    )
  );
  const detailRows: Array<{ label: string; value: string; mono?: boolean }> = [];
  if (incident.street?.trim()) detailRows.push({ label: 'Straat', value: incident.street.trim() });
  if (incident.postalCode?.trim()) detailRows.push({ label: 'Postcode', value: incident.postalCode.trim(), mono: true });
  if (isRealName(incident.city)) detailRows.push({ label: 'Plaats', value: incident.city.trim() });
  if (incident.road?.trim()) detailRows.push({ label: 'Weg', value: incident.road.trim(), mono: true });
  if (isRealName(incident.municipality)) detailRows.push({ label: 'Gemeente', value: incident.municipality!.trim() });
  if (isRealName(incident.region)) detailRows.push({ label: 'Regio', value: incident.region.trim() });
  if (isRealName(incident.province)) detailRows.push({ label: 'Provincie', value: incident.province.trim() });
  if (sourceList.length > 0) detailRows.push({ label: sourceList.length > 1 ? 'Bronnen' : 'Bron', value: sourceList.join(', ') });

  const elapsedSec = Math.max(0, Math.floor((nowMillis - baseTimestamp) / 1000));
  const turnoutSec = route?.turnoutSeconds ?? safeDiscMeta.turnoutSeconds;
  const totalEtaSec = route?.totalEtaSeconds ?? turnoutSec + 300;
  const remainingSec = Math.max(0, totalEtaSec - elapsedSec);
  const arrived = elapsedSec >= totalEtaSec;

  const activeStage = elapsedSec < turnoutSec ? 0 : arrived ? 2 : 1;
  const progressPct = Math.min(100, Math.max(0, (elapsedSec / Math.max(1, totalEtaSec)) * 100));

  const formatClock = (ms: number) =>
    new Date(ms).toLocaleTimeString('nl-NL', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZone: 'Europe/Amsterdam',
    });

  const tMelding = baseTimestamp;
  const tUitruk = tMelding + turnoutSec * 1000;
  const tTerPlaatse = tMelding + totalEtaSec * 1000;

  const activeStepText =
    loadStage === 'geocode'
      ? 'Locatie bepalen…'
      : loadStage === 'station'
        ? `Dichtstbijzijnde ${discLabel.toLowerCase()}post zoeken…`
        : 'Aanrijtijd & route berekenen…';

  return (
    <div className="min-h-dvh p112-bg p112-text pb-content-safe">
      {/* Compact Top Bar — identical to normal app view */}
      <div className="sticky top-0 z-30 p112-surface border-b p112-border px-3 py-2 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={livestreamMode ? undefined : onBack}
          className="inline-flex items-center px-3.5 py-2 min-h-[42px] rounded-xl p112-surface-variant p112-text text-sm font-semibold whitespace-nowrap active:scale-[0.97] transition-transform"
        >
          ← Monitor
        </button>
        <div className="min-w-0 flex-1 text-center">
          <p className="text-xs font-semibold p112-text-muted truncate">Melding & Rit-HUD</p>
        </div>
        <button
          type="button"
          onClick={livestreamMode ? undefined : () => onToggleFavorite(incident)}
          aria-label={isFavorite ? 'Verwijder uit favorieten' : 'Voeg toe aan favorieten'}
          className="min-w-[42px] min-h-[42px] rounded-xl p112-surface-variant flex items-center justify-center p112-text active:scale-[0.97] transition-transform"
        >
          {isFavorite ? (
            <BookmarkCheck className="w-5 h-5" style={{ color: 'var(--p112-live)' }} />
          ) : (
            <Bookmark className="w-5 h-5" />
          )}
        </button>
      </div>

      {/* Main Content — meldinginformatie is always immediately visible */}
      <div className="max-w-5xl mx-auto px-4 pt-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Melding Hero + Route Map */}
        <div className="lg:col-span-7 flex flex-col gap-3">
          {/* Instant Meldinginformatie Header */}
          <section className="p112-surface border p112-border rounded-2xl p-4">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 min-w-0 truncate">
                <span className="font-bold whitespace-nowrap" style={{ color: accentColor }}>
                  {incident.priorityCode}
                </span>
                <span className="p112-text-muted" aria-hidden="true">·</span>
                <span className="font-semibold whitespace-nowrap" style={{ color: discColor }}>
                  {discLabel}
                </span>
                <span className="p112-text-muted" aria-hidden="true">·</span>
                <span className="p112-text-muted truncate">
                  {formatRelativeNl(baseTimestamp, nowMillis)}
                </span>
              </div>
              <span className="p112-text-muted font-mono-data shrink-0">{incident.timeDisplay}</span>
            </div>

            <h1 className="text-base sm:text-lg font-bold p112-text mt-2 leading-snug break-words">
              {niceTitle || 'P2000-melding'}
            </h1>
            {secondarySummary && (
              <p className="text-xs p112-text-muted mt-1 leading-relaxed break-words">
                {secondarySummary}
              </p>
            )}
            <p className="text-xs p112-text-muted mt-2 inline-flex items-start gap-1.5">
              <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{displayAddress(incident)}</span>
            </p>

            {/* Primary Actions — visually identical in livestream, external navigation blocked */}
            <div className="mt-3 pt-3 border-t p112-border flex flex-wrap gap-2">
              {knownAddr && mapsUrl ? (
                livestreamMode ? (
                  <button
                    type="button"
                    aria-disabled="true"
                    className="flex-1 min-w-[140px] min-h-[44px] rounded-xl p112-primary-bg text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-default"
                  >
                    <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                    Open op Google Maps
                  </button>
                ) : (
                  <a
                    href={mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 min-w-[140px] min-h-[44px] rounded-xl p112-primary-bg text-xs font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
                  >
                    <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                    Open op Google Maps
                  </a>
                )
              ) : (
                <button
                  type="button"
                  disabled
                  className="flex-1 min-w-[140px] min-h-[44px] rounded-xl p112-surface-variant p112-text-muted text-xs font-semibold inline-flex items-center justify-center gap-2 opacity-55 cursor-not-allowed"
                >
                  <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                  Adres onbekend (Google Maps uit)
                </button>
              )}
              {safeSourceUrl &&
                (livestreamMode ? (
                  <span
                    aria-disabled="true"
                    className="min-h-[44px] px-3.5 rounded-xl p112-surface-variant p112-text text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-default"
                  >
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    Bron
                  </span>
                ) : (
                  <a
                    href={safeSourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-3.5 rounded-xl p112-surface-variant p112-text text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    Bron
                  </a>
                ))}
            </div>
          </section>

          {/* REV Hazardous-Substances Nearby Warning Card (~850m) */}
          {nearbyRiskSite && (
            <section
              className="p112-surface border rounded-2xl p-4 space-y-2.5"
              style={{ borderColor: 'var(--p112-brandweer)' }}
              role="alert"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  className="w-5 h-5 shrink-0 mt-0.5"
                  style={{ color: 'var(--p112-brandweer)' }}
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <h2 className="text-xs sm:text-sm font-bold p112-text">
                    Bedrijf met gevaarlijke stoffen
                  </h2>
                  <p className="text-xs p112-text-muted mt-0.5 leading-relaxed">
                    Op of nabij deze locatie bevindt zich een bedrijf dat werkt met gevaarlijke stoffen.
                  </p>
                  <p className="text-xs font-semibold p112-text mt-1.5">
                    {nearbyRiskSite.name}
                    {typeof nearbyRiskSite.distanceMeters === 'number' && (
                      <span className="font-mono-data p112-text-muted font-normal">
                        {' '}· ca. {nearbyRiskSite.distanceMeters} m
                      </span>
                    )}
                  </p>
                </div>
              </div>
              {onOpenRiskMap && (
                <button
                  type="button"
                  onClick={
                    livestreamMode
                      ? undefined
                      : () =>
                          onOpenRiskMap({
                            lat: nearbyRiskSite.lat,
                            lon: nearbyRiskSite.lon,
                            siteId: nearbyRiskSite.siteId,
                            siteName: nearbyRiskSite.name,
                          })
                  }
                  className="w-full min-h-[40px] px-3.5 rounded-xl p112-surface-variant border p112-border text-xs font-semibold p112-text hover:opacity-90 active:scale-[0.98] transition-transform"
                >
                  Bekijk verder
                </button>
              )}
            </section>
          )}

          {/* Route Map */}
          <div className="p112-surface border p112-border rounded-2xl overflow-hidden h-[250px] sm:h-[310px] lg:h-[360px] relative">
            {noCoords ? (
              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center p112-surface-variant">
                <p className="text-sm font-semibold p112-text">Geen kaartlocatie beschikbaar</p>
                <p className="text-xs p112-text-muted mt-1">
                  Deze melding bevat onvoldoende adresgegevens voor een route.
                </p>
              </div>
            ) : (
              <LiveMap
                incidents={[incident]}
                selectedIncidentId={incident.incidentId}
                isDark={isDark}
                route={route}
                compact
              />
            )}
          </div>

          {/* Full Meldingdetails & Originele P2000-tekst */}
          <section className="p112-surface border p112-border rounded-2xl p-4 space-y-3">
            <h2 className="text-xs font-semibold p112-text">Meldingdetails</h2>

            {detailRows.length > 0 && (
              <dl className="divide-y divide-[var(--p112-outline)] text-xs">
                {detailRows.map((row) => (
                  <div key={row.label} className="py-1.5 flex items-start justify-between gap-3">
                    <dt className="p112-text-muted shrink-0">{row.label}</dt>
                    <dd
                      className={`p112-text text-right break-words min-w-0 ${
                        row.mono ? 'font-mono-data' : ''
                      }`}
                    >
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>
            )}

            {(callSigns.length > 0 || capcodes.length > 0) && (
              <div className="pt-2.5 border-t p112-border text-xs space-y-1.5">
                {callSigns.length > 0 && (
                  <div className="flex items-start justify-between gap-3">
                    <span className="p112-text-muted shrink-0">Roepnummers</span>
                    <span className="font-mono-data p112-text text-right break-words min-w-0">
                      {callSigns.join(', ')}
                    </span>
                  </div>
                )}
                {capcodes.length > 0 && (
                  <div className="flex items-start justify-between gap-3">
                    <span className="p112-text-muted shrink-0">Capcodes</span>
                    <span className="font-mono-data p112-text text-right break-words min-w-0">
                      {capcodes.join(', ')}
                    </span>
                  </div>
                )}
              </div>
            )}

            {rawMessages.length > 0 && (
              <div className="pt-2.5 border-t p112-border space-y-1.5">
                <p className="text-[11px] font-medium p112-text-muted">
                  {rawMessages.length > 1 ? 'Originele P2000-teksten' : 'Originele P2000-tekst'}
                </p>
                {rawMessages.map((msg, idx) => (
                  <p
                    key={idx}
                    className="text-xs font-mono-data p112-text p112-surface-variant border p112-border rounded-xl p-2.5 leading-relaxed break-words"
                  >
                    {msg}
                  </p>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Telemetry & 3-Step Timeline */}
        <div className="lg:col-span-5 flex flex-col gap-3">
          {/* Aftelklok & Route Status */}
          <div className="p112-surface border p112-border rounded-2xl p-4">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold p112-text">
              <span className="inline-flex items-center gap-1.5">
                <RouteIcon className="w-3.5 h-3.5 p112-text-muted" aria-hidden="true" />
                Rit-HUD
              </span>
              {loading && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium p112-text-muted">
                  <span
                    className="inline-block w-3 h-3 rounded-full border-2 border-t-transparent animate-spin"
                    style={{
                      borderColor: 'var(--p112-outline)',
                      borderTopColor: accentColor,
                    }}
                    aria-hidden="true"
                  />
                  {activeStepText}
                </span>
              )}
            </div>

            <div className="mt-3 pt-3 border-t p112-border flex items-end justify-between gap-3">
              <div>
                <p className="text-[11px] font-medium p112-text-muted">
                  {arrived
                    ? 'Geschatte aankomst bereikt'
                    : activeStage === 0
                      ? 'Geschatte opkomst + rit'
                      : 'Resterende aanrijtijd'}
                </p>
                <div
                  className="text-4xl font-bold font-mono-data tracking-tight mt-0.5 leading-none"
                  style={{
                    color: arrived
                      ? 'var(--p112-live)'
                      : incident.priority === 1
                        ? prioColor
                        : 'var(--p112-text)',
                  }}
                >
                  {arrived ? '00:00' : formatDurationMmSs(remainingSec)}
                </div>
              </div>
              <div className="text-right font-mono-data text-xs p112-text-muted">
                <div>{route ? `${(route.distanceMeters / 1000).toFixed(1)} km` : '—'}</div>
                <div className="mt-0.5">
                  {route ? `${Math.round(route.durationSeconds / 60)} min rit` : '—'}
                </div>
              </div>
            </div>

            {/* Progress bar */}
            <div className="mt-3 h-1.5 w-full rounded-full p112-surface-variant overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${progressPct}%`,
                  backgroundColor: arrived ? 'var(--p112-live)' : accentColor,
                }}
              />
            </div>

            {route?.approximate && (
              <p className="text-[11px] p112-text-muted mt-2">
                Indicatieve schatting op basis van wijk-/plaatscoördinaten.
              </p>
            )}
          </div>

          {/* 3-Staps Tijdlijn */}
          <div className="p112-surface border p112-border rounded-2xl p-4">
            <div className="flex items-center gap-2 text-xs font-semibold p112-text mb-3">
              <Clock className="w-3.5 h-3.5 p112-text-muted" aria-hidden="true" />
              <span>Tijdlijn (3 stappen)</span>
            </div>
            <ol className="space-y-3">
              {[
                {
                  label: 'Melding',
                  sub: 'Alarmering ontvangen',
                  time: formatClock(tMelding),
                  done: true,
                  active: activeStage === 0,
                },
                {
                  label: 'Uitrukken',
                  sub: `Opkomsttijd ±${Math.round((turnoutSec / 60) * 10) / 10} min`,
                  time: formatClock(tUitruk),
                  done: elapsedSec >= turnoutSec,
                  active: activeStage === 1,
                },
                {
                  label: 'Ter plaatse',
                  sub: 'Geschatte aankomst',
                  time: formatClock(tTerPlaatse),
                  done: arrived,
                  active: activeStage === 2,
                },
              ].map((step, i) => (
                <li key={step.label} className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="flex flex-col items-center pt-1">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{
                          backgroundColor: step.active
                            ? accentColor
                            : step.done
                              ? 'var(--p112-live)'
                              : 'var(--p112-outline)',
                        }}
                      />
                      {i < 2 && (
                        <span
                          className="w-px h-5 mt-1"
                          style={{ backgroundColor: 'var(--p112-outline)' }}
                        />
                      )}
                    </div>
                    <div>
                      <p
                        className={`text-xs font-semibold leading-tight ${
                          step.active || step.done ? 'p112-text' : 'p112-text-muted'
                        }`}
                      >
                        {step.label}
                      </p>
                      <p className="text-[11px] p112-text-muted mt-0.5">{step.sub}</p>
                    </div>
                  </div>
                  <span className="text-xs font-mono-data p112-text-muted shrink-0 pt-0.5">
                    {step.time}
                  </span>
                </li>
              ))}
            </ol>
          </div>

          {/* Vertrekpost */}
          <div className="p112-surface border p112-border rounded-2xl p-4 space-y-2.5">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-xl p112-surface-variant flex items-center justify-center shrink-0">
                <Building2 className="w-4 h-4 p112-text" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] p112-text-muted">Geschatte vertrekpost</p>
                <p className="text-sm font-semibold p112-text truncate">
                  {route?.station.name || (loading ? 'Post opzoeken…' : 'Geen post gevonden')}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] p112-text-muted">
              <RouteIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Route via OSRM · Posten via Overpass · Geocoding via Nominatim/Photon</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
