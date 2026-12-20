import { useEffect, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  Building2,
  Clock,
  ExternalLink,
  Navigation,
  Route as RouteIcon,
} from 'lucide-react';
import { Incident, RouteEstimate } from '../types/pulse';
import {
  DISCIPLINE_META,
  formatDurationMmSs,
  getDisciplineHex,
  getPriorityHex,
} from '../lib/theme';
import { buildGoogleMapsUrl, haversineKm, resolveApproxCoords } from '../lib/geo';
import { LiveMap } from './LiveMap';

interface RitHudViewProps {
  incident: Incident;
  isDark: boolean;
  isFavorite: boolean;
  onToggleFavorite: (incident: Incident) => void;
  onBack: () => void;
}

export function RitHudView({
  incident,
  isDark,
  isFavorite,
  onToggleFavorite,
  onBack,
}: RitHudViewProps) {
  const [route, setRoute] = useState<RouteEstimate | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowMillis, setNowMillis] = useState(() => Date.now());

  // 1-second tick for countdown clock
  useEffect(() => {
    const id = window.setInterval(() => setNowMillis(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Load geocoding -> Overpass station -> OSRM driving route
  useEffect(() => {
    let cancelled = false;
    async function computeRoute() {
      setLoading(true);
      const discMeta = DISCIPLINE_META[incident.discipline] || DISCIPLINE_META.OVERIG;

      // 1. Target coordinates
      let targetLat: number | undefined = incident.latitude;
      let targetLon: number | undefined = incident.longitude;
      let approximate = !incident.exactLocation;

      if (targetLat === undefined || targetLon === undefined) {
        const query = [incident.street, incident.city].filter(Boolean).join(', ');
        if (query.length >= 3) {
          try {
            const gr = await fetch(`/api/geocode?q=${encodeURIComponent(query)}`);
            if (gr.ok) {
              const g = (await gr.json()) as { lat: number; lon: number };
              targetLat = g.lat;
              targetLon = g.lon;
              approximate = false;
            }
          } catch {
            // Fall through to centroid
          }
        }
      }

      if (targetLat === undefined || targetLon === undefined) {
        const fallback = resolveApproxCoords(incident);
        if (!fallback) {
          if (!cancelled) setLoading(false);
          return;
        }
        [targetLat, targetLon] = fallback;
        approximate = true;
      }

      // 2. Nearest station via Overpass
      let station = {
        name:
          incident.discipline === 'BRANDWEER'
            ? `Brandweerpost ${incident.city || incident.region}`
            : incident.discipline === 'AMBULANCE'
              ? `Ambulancepost ${incident.city || incident.region}`
              : incident.discipline === 'POLITIE'
                ? `Politiepost ${incident.city || incident.region}`
                : incident.discipline === 'KNRM'
                  ? `KNRM-station ${incident.region}`
                  : `MMT-standplaats ${incident.region}`,
        lat: targetLat + 0.018,
        lon: targetLon - 0.021,
        city: incident.city || incident.region,
        distKm: 2.6,
      };

      try {
        const sr = await fetch(
          `/api/stations?lat=${targetLat}&lon=${targetLon}&discipline=${encodeURIComponent(incident.discipline)}`
        );
        if (sr.ok) {
          const sj = (await sr.json()) as { station: typeof station | null };
          if (sj.station) {
            station = sj.station;
          }
        }
      } catch {
        // Keep approximate station fallback
      }

      // 3. OSRM driving route
      let distanceMeters = Math.round(haversineKm(station.lat, station.lon, targetLat, targetLon) * 1000 * 1.28);
      let durationSeconds = Math.max(90, Math.round((distanceMeters / 1000 / (incident.priority === 1 ? 68 : 48)) * 3600));
      let coordinates: [number, number][] = [];

      if (incident.discipline === 'TRAUMAHELI') {
        distanceMeters = Math.round(haversineKm(station.lat, station.lon, targetLat, targetLon) * 1000);
        durationSeconds = Math.max(120, Math.round((distanceMeters / 1000 / 230) * 3600));
      } else {
        try {
          const rr = await fetch(
            `/api/route?fromLat=${station.lat}&fromLon=${station.lon}&toLat=${targetLat}&toLon=${targetLon}`
          );
          if (rr.ok) {
            const rj = (await rr.json()) as {
              distanceMeters: number;
              durationSeconds: number;
              coordinates: [number, number][];
            };
            distanceMeters = rj.distanceMeters;
            durationSeconds =
              incident.priority === 1
                ? Math.max(45, Math.round(rj.durationSeconds * 0.78))
                : rj.durationSeconds;
            coordinates = rj.coordinates;
          } else {
            approximate = true;
          }
        } catch {
          approximate = true;
        }
      }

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
        setLoading(false);
      }
    }

    computeRoute();
    return () => {
      cancelled = true;
    };
  }, [incident]);

  const discColor = getDisciplineHex(incident.discipline, isDark);
  const prioColor = getPriorityHex(incident.priority, isDark);
  const discLabel = DISCIPLINE_META[incident.discipline]?.label || 'Overig';

  const elapsedSec = Math.max(0, Math.floor((nowMillis - incident.incidentTimestampMillis) / 1000));
  const turnoutSec = route?.turnoutSeconds ?? DISCIPLINE_META[incident.discipline].turnoutSeconds;
  const totalEtaSec = route?.totalEtaSeconds ?? turnoutSec + 300;
  const remainingSec = Math.max(0, totalEtaSec - elapsedSec);
  const arrived = elapsedSec >= totalEtaSec;

  // Timeline stage: 0 = Melding, 1 = Uitrukken, 2 = Ter plaatse
  const activeStage = elapsedSec < turnoutSec ? 0 : arrived ? 2 : 1;

  const progressPct = Math.min(100, Math.max(0, (elapsedSec / Math.max(1, totalEtaSec)) * 100));

  const formatClock = (ms: number) =>
    new Date(ms).toLocaleTimeString('nl-NL', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZone: 'Europe/Amsterdam',
    });

  const tMelding = incident.incidentTimestampMillis;
  const tUitruk = tMelding + turnoutSec * 1000;
  const tTerPlaatse = tMelding + totalEtaSec * 1000;

  return (
    <div className="animate-p112-in pb-content-safe">
      {/* Compact Top Bar */}
      <div className="sticky top-0 z-30 p112-surface border-b p112-border px-3 py-2 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center px-3.5 py-2 min-h-[42px] rounded-xl p112-surface-variant p112-text text-sm font-semibold whitespace-nowrap active:scale-[0.97] transition-transform"
        >
          ← Monitor
        </button>
        <div className="min-w-0 flex-1 text-center">
          <p className="text-xs font-semibold p112-text-muted truncate">Pulse 112 Rit-HUD</p>
        </div>
        <button
          type="button"
          onClick={() => onToggleFavorite(incident)}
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

      {/* Main Content */}
      <div className="max-w-5xl mx-auto px-4 pt-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Route Map */}
        <div className="lg:col-span-7">
          <div className="p112-surface border p112-border rounded-2xl overflow-hidden h-[260px] sm:h-[320px] lg:h-[440px] relative">
            <LiveMap
              incidents={[incident]}
              selectedIncidentId={incident.incidentId}
              isDark={isDark}
              route={route}
              compact
            />
            {loading && (
              <div className="absolute inset-0 flex items-center justify-center p112-surface/80 backdrop-blur-sm z-10">
                <span className="text-xs font-medium p112-text">Route & dichtstbijzijnde post berekenen…</span>
              </div>
            )}
          </div>
        </div>

        {/* Telemetry & 3-Step Timeline */}
        <div className="lg:col-span-5 flex flex-col gap-3">
          {/* Countdown Hero */}
          <div className="p112-surface border p112-border rounded-2xl p-4">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold" style={{ color: incident.priority === 1 ? prioColor : discColor }}>
                {incident.priorityCode} · {discLabel}
              </span>
              <span className="p112-text-muted font-mono-data">{incident.timeDisplay}</span>
            </div>
            <h1 className="text-base font-bold p112-text mt-1.5 leading-snug">
              {incident.readableSummary}
            </h1>
            <p className="text-xs p112-text-muted mt-1">
              {[incident.street, incident.city, incident.region].filter(Boolean).join(' · ') || 'Locatie onbekend'}
            </p>

            {/* Aftelklok */}
            <div className="mt-4 pt-4 border-t p112-border flex items-end justify-between gap-3">
              <div>
                <p className="text-[11px] font-medium p112-text-muted">
                  {arrived ? 'Geschatte aankomst bereikt' : activeStage === 0 ? 'Geschatte opkomst + rit' : 'Resterende aanrijtijd'}
                </p>
                <div
                  className="text-4xl font-bold font-mono-data tracking-tight mt-0.5 leading-none"
                  style={{ color: arrived ? 'var(--p112-live)' : incident.priority === 1 ? prioColor : 'var(--p112-text)' }}
                >
                  {arrived ? '00:00' : formatDurationMmSs(remainingSec)}
                </div>
              </div>
              <div className="text-right font-mono-data text-xs p112-text-muted">
                <div>{route ? `${(route.distanceMeters / 1000).toFixed(1)} km` : '—'}</div>
                <div className="mt-0.5">{route ? `${Math.round(route.durationSeconds / 60)} min rit` : '—'}</div>
              </div>
            </div>

            {/* Progress bar */}
            <div className="mt-3 h-1.5 w-full rounded-full p112-surface-variant overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${progressPct}%`,
                  backgroundColor: arrived ? 'var(--p112-live)' : incident.priority === 1 ? prioColor : discColor,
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
                { label: 'Melding', sub: 'Alarmering ontvangen', time: formatClock(tMelding), done: true, active: activeStage === 0 },
                { label: 'Uitrukken', sub: `Opkomsttijd ±${Math.round(turnoutSec / 60 * 10) / 10} min`, time: formatClock(tUitruk), done: elapsedSec >= turnoutSec, active: activeStage === 1 },
                { label: 'Ter plaatse', sub: 'Geschatte aankomst', time: formatClock(tTerPlaatse), done: arrived, active: activeStage === 2 },
              ].map((step, i) => (
                <li key={step.label} className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="flex flex-col items-center pt-1">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{
                          backgroundColor: step.active
                            ? incident.priority === 1 ? prioColor : discColor
                            : step.done
                              ? 'var(--p112-live)'
                              : 'var(--p112-outline)',
                        }}
                      />
                      {i < 2 && <span className="w-px h-5 mt-1" style={{ backgroundColor: 'var(--p112-outline)' }} />}
                    </div>
                    <div>
                      <p className={`text-xs font-semibold leading-tight ${step.active ? 'p112-text' : step.done ? 'p112-text' : 'p112-text-muted'}`}>
                        {step.label}
                      </p>
                      <p className="text-[11px] p112-text-muted mt-0.5">{step.sub}</p>
                    </div>
                  </div>
                  <span className="text-xs font-mono-data p112-text-muted shrink-0 pt-0.5">{step.time}</span>
                </li>
              ))}
            </ol>
          </div>

          {/* Vertrekpost & Details */}
          <div className="p112-surface border p112-border rounded-2xl p-4 space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-xl p112-surface-variant flex items-center justify-center shrink-0">
                <Building2 className="w-4 h-4 p112-text" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] p112-text-muted">Geschatte vertrekpost</p>
                <p className="text-sm font-semibold p112-text truncate">
                  {route?.station.name || 'Zoeken naar dichtstbijzijnde post…'}
                </p>
              </div>
            </div>

            {(incident.callSigns.length > 0 || incident.capcodes.length > 0) && (
              <div className="pt-2.5 border-t p112-border text-xs space-y-1.5">
                {incident.callSigns.length > 0 && (
                  <div className="flex items-start justify-between gap-2">
                    <span className="p112-text-muted shrink-0">Roepnummers</span>
                    <span className="font-mono-data p112-text text-right">{incident.callSigns.join(', ')}</span>
                  </div>
                )}
                {incident.capcodes.length > 0 && (
                  <div className="flex items-start justify-between gap-2">
                    <span className="p112-text-muted shrink-0">Capcodes</span>
                    <span className="font-mono-data p112-text text-right">{incident.capcodes.slice(0, 4).join(', ')}</span>
                  </div>
                )}
              </div>
            )}

            <div className="pt-2 flex flex-wrap gap-2">
              <a
                href={buildGoogleMapsUrl(incident)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 min-w-[140px] min-h-[44px] rounded-xl p112-primary-bg text-xs font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
              >
                <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                Open in Google Maps
              </a>
              {incident.sourceUrl && (
                <a
                  href={incident.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-3.5 rounded-xl p112-surface-variant p112-text text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  Bron
                </a>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] p112-text-muted">
              <RouteIcon className="w-3 h-3" aria-hidden="true" />
              <span>Route via OSRM · Posten via Overpass · Geocoding via Nominatim/Photon</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
