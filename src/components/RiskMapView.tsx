import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Flame,
  Info,
  Layers,
  MapPin,
  Navigation,
  Search,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import { authFetch } from '../lib/apiFetch';
import { ensureLeafletZoomGuard, safeRemoveLeafletMap } from '../lib/leafletSafe';

export interface RiskMapFocus {
  lat: number;
  lon: number;
  siteId?: string;
  siteName?: string;
}

interface RevSiteItem {
  id: string;
  siteId: string;
  name: string;
  operator: string;
  activities: string;
  labels: string;
  revCategory: string;
  categoryGroup: 'seveso' | 'storage' | 'gas' | 'other';
  categoryLabel: string;
  description: string;
  lat: number;
  lon: number;
  distanceMeters?: number;
  polygon?: [number, number][];
}

interface RevZoneDetail {
  id: string;
  zoneType: 'gifwolk' | 'explosie' | 'brand';
  zoneLabel: string;
  hoortbij: string;
  activity: string;
  substanceName: string | null;
  substanceCategory: string | null;
  substanceUnknown: boolean;
  bleve: boolean | null;
  fireType: string | null;
  distance: string | null;
  riskNature: string | null;
  revCategory: string | null;
}

interface RiskMapViewProps {
  isDark: boolean;
  onBack: () => void;
  initialFocus?: RiskMapFocus | null;
}

const REV_WMS_URL = 'https://rev-portaal.nl/geoserver/wms';
const MIN_SITE_ZOOM = 11;

const WMS_LAYERS = [
  {
    key: 'gifwolk' as const,
    label: 'Gifwolk',
    layerName: 'rev_public:ev_gifwolkaandachtsgebieden',
    color: '#059669',
    darkColor: '#34D399',
    icon: Wind,
  },
  {
    key: 'explosie' as const,
    label: 'Explosie',
    layerName: 'rev_public:ev_explosieaandachtsgebieden',
    color: '#EA580C',
    darkColor: '#FB923C',
    icon: Zap,
  },
  {
    key: 'brand' as const,
    label: 'Brand',
    layerName: 'rev_public:ev_brandaandachtsgebieden',
    color: '#DC2626',
    darkColor: '#F87171',
    icon: Flame,
  },
];

const SITE_CATEGORIES: Array<{
  group: RevSiteItem['categoryGroup'];
  label: string;
  color: string;
  darkColor: string;
}> = [
  { group: 'seveso', label: 'Seveso', color: '#DC2626', darkColor: '#F87171' },
  { group: 'storage', label: 'Opslag/brandstoffen/gas', color: '#EA580C', darkColor: '#FB923C' },
  { group: 'gas', label: 'Aardgas/mijnbouw', color: '#2563EB', darkColor: '#60A5FA' },
  { group: 'other', label: 'Overig', color: '#64748B', darkColor: '#94A3B8' },
];

const QUICK_JUMPS: Array<{ label: string; lat: number; lon: number; zoom: number }> = [
  { label: 'Heel Nederland', lat: 52.15, lon: 5.29, zoom: 7 },
  { label: 'Rotterdam-Rijnmond', lat: 51.895, lon: 4.28, zoom: 12 },
  { label: 'Moerdijk', lat: 51.682, lon: 4.595, zoom: 13 },
  { label: 'Chemelot / Geleen', lat: 50.975, lon: 5.798, zoom: 13 },
  { label: 'Amsterdam Westpoort', lat: 52.405, lon: 4.785, zoom: 12 },
  { label: 'IJmuiden', lat: 52.468, lon: 4.618, zoom: 13 },
  { label: 'Vlissingen-Oost', lat: 51.454, lon: 3.686, zoom: 13 },
  { label: 'Delfzijl / Eemshaven', lat: 53.374, lon: 6.892, zoom: 12 },
  { label: 'Dordrecht / Zwijndrecht', lat: 51.812, lon: 4.652, zoom: 13 },
];

function getCategoryColor(group: RevSiteItem['categoryGroup'], isDark: boolean): string {
  const found = SITE_CATEGORIES.find((c) => c.group === group) || SITE_CATEGORIES[3];
  return isDark ? found.darkColor : found.color;
}

export function RiskMapView({ isDark, onBack, initialFocus }: RiskMapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const wmsRefs = useRef<Record<'gifwolk' | 'explosie' | 'brand', L.TileLayer.WMS | null>>({
    gifwolk: null,
    explosie: null,
    brand: null,
  });
  const sitesLayerRef = useRef<L.LayerGroup | null>(null);
  const footprintLayerRef = useRef<L.LayerGroup | null>(null);
  const loadAbortRef = useRef<AbortController | null>(null);
  const fetchTimerRef = useRef<number | null>(null);
  const appliedFocusKeyRef = useRef<string>('');

  const [enabledZones, setEnabledZones] = useState<Record<'gifwolk' | 'explosie' | 'brand', boolean>>({
    gifwolk: true,
    explosie: true,
    brand: true,
  });
  const [legendOpen, setLegendOpen] = useState(false);
  const [zoom, setZoom] = useState(initialFocus ? 14 : 7);
  const [sites, setSites] = useState<RevSiteItem[]>([]);
  const [loadingSites, setLoadingSites] = useState(false);
  const [sitesError, setSitesError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<RevSiteItem[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [selectedSite, setSelectedSite] = useState<RevSiteItem | null>(null);
  const [zones, setZones] = useState<RevZoneDetail[]>([]);
  const [loadingZones, setLoadingZones] = useState(false);
  const [zonesError, setZonesError] = useState<string | null>(null);

  const loadZonesForSite = useCallback(async (siteId: string) => {
    if (!siteId) {
      setZones([]);
      return;
    }
    setLoadingZones(true);
    setZonesError(null);
    try {
      const res = await authFetch(`/api/rev?action=zones&siteId=${encodeURIComponent(siteId)}`);
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || 'Aandachtsgebieden konden niet worden opgehaald.');
      }
      const data = (await res.json()) as { zones?: RevZoneDetail[] };
      setZones(Array.isArray(data.zones) ? data.zones : []);
    } catch (err) {
      setZones([]);
      setZonesError(
        err instanceof Error ? err.message : 'Aandachtsgebieden tijdelijk niet beschikbaar.'
      );
    } finally {
      setLoadingZones(false);
    }
  }, []);

  const selectSite = useCallback(
    (site: RevSiteItem, centerOnMap = false) => {
      setSelectedSite(site);
      void loadZonesForSite(site.siteId);
      if (centerOnMap && mapRef.current) {
        try {
          const size = mapRef.current.getSize();
          mapRef.current.setView([site.lat, site.lon], Math.max(mapRef.current.getZoom(), 14), {
            animate: size.x > 0 && size.y > 0,
          });
        } catch {
          // Ignore transient map error
        }
      }
    },
    [loadZonesForSite]
  );

  const loadSitesInViewport = useCallback(async (map: L.Map) => {
    const z = map.getZoom();
    setZoom(z);
    if (z < MIN_SITE_ZOOM) {
      setSitesError(null);
      setLoadingSites(false);
      return;
    }

    const bounds = map.getBounds();
    const minLat = Math.max(50.5, bounds.getSouth());
    const maxLat = Math.min(53.8, bounds.getNorth());
    const minLon = Math.max(3.1, bounds.getWest());
    const maxLon = Math.min(7.4, bounds.getEast());
    if (minLat >= maxLat || minLon >= maxLon) return;

    // Cap span so viewport stays inside server WFS limits
    if (maxLat - minLat > 0.78 || maxLon - minLon > 1.18) {
      setSitesError('Zoom verder in om alle bedrijfslocaties in beeld te laden.');
      return;
    }

    if (loadAbortRef.current) {
      loadAbortRef.current.abort();
    }
    const controller = new AbortController();
    loadAbortRef.current = controller;

    setLoadingSites(true);
    setSitesError(null);
    try {
      const qs = new URLSearchParams({
        action: 'sites',
        minLat: minLat.toFixed(5),
        minLon: minLon.toFixed(5),
        maxLat: maxLat.toFixed(5),
        maxLon: maxLon.toFixed(5),
      });
      const res = await authFetch(`/api/rev?${qs.toString()}`, { signal: controller.signal });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || 'REV-locaties tijdelijk niet beschikbaar.');
      }
      const data = (await res.json()) as { sites?: RevSiteItem[] };
      const list = Array.isArray(data.sites) ? data.sites : [];
      setSites(list);

      // If opened via "Bekijk verder" with a siteId, auto-select once loaded
      if (initialFocus?.siteId && !appliedFocusKeyRef.current.endsWith(':selected')) {
        const hit = list.find((s) => s.siteId === initialFocus.siteId);
        if (hit) {
          appliedFocusKeyRef.current = `${initialFocus.siteId}:selected`;
          selectSite(hit, false);
        }
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setSitesError(
        err instanceof Error ? err.message : 'REV-locaties tijdelijk niet bereikbaar.'
      );
    } finally {
      setLoadingSites(false);
    }
  }, [initialFocus?.siteId, selectSite]);

  // Initialize Leaflet map + official REV WMS overlays
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    ensureLeafletZoomGuard();

    const startCenter: [number, number] = initialFocus
      ? [initialFocus.lat, initialFocus.lon]
      : [52.15, 5.29];
    const startZoom = initialFocus ? 14 : 7;

    const map = L.map(containerRef.current, {
      center: startCenter,
      zoom: startZoom,
      minZoom: 6,
      maxZoom: 18,
      zoomControl: true,
      attributionControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; OpenStreetMap · Data: REV (rev-portaal.nl)',
    }).addTo(map);

    // Transparent PNG WMS overlays (EPSG:3857) from official REV Geoserver
    for (const def of WMS_LAYERS) {
      const wms = L.tileLayer.wms(REV_WMS_URL, {
        layers: def.layerName,
        format: 'image/png',
        transparent: true,
        version: '1.1.1',
        opacity: 0.55,
        attribution: 'REV',
      });
      wms.addTo(map);
      wmsRefs.current[def.key] = wms;
    }

    footprintLayerRef.current = L.layerGroup().addTo(map);
    sitesLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const scheduleLoad = () => {
      if (fetchTimerRef.current) window.clearTimeout(fetchTimerRef.current);
      fetchTimerRef.current = window.setTimeout(() => {
        void loadSitesInViewport(map);
      }, 350);
    };

    map.on('moveend zoomend', scheduleLoad);

    const resizeTimer = window.setTimeout(() => {
      if (mapRef.current !== map) return;
      try {
        map.invalidateSize();
        scheduleLoad();
      } catch {
        // Ignore if unmounted
      }
    }, 180);

    return () => {
      window.clearTimeout(resizeTimer);
      if (fetchTimerRef.current) window.clearTimeout(fetchTimerRef.current);
      if (loadAbortRef.current) loadAbortRef.current.abort();
      mapRef.current = null;
      sitesLayerRef.current = null;
      footprintLayerRef.current = null;
      wmsRefs.current = { gifwolk: null, explosie: null, brand: null };
      safeRemoveLeafletMap(map);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Toggle WMS visibility cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    for (const def of WMS_LAYERS) {
      const layer = wmsRefs.current[def.key];
      if (!layer) continue;
      if (enabledZones[def.key]) {
        if (!map.hasLayer(layer)) layer.addTo(map);
      } else {
        if (map.hasLayer(layer)) map.removeLayer(layer);
      }
    }
  }, [enabledZones]);

  // Apply updated initialFocus if navigating from Rit-HUD
  useEffect(() => {
    if (!initialFocus || !mapRef.current) return;
    const key = `${initialFocus.lat.toFixed(5)},${initialFocus.lon.toFixed(5)},${initialFocus.siteId || ''}`;
    if (appliedFocusKeyRef.current === key) return;
    appliedFocusKeyRef.current = key;
    mapRef.current.setView([initialFocus.lat, initialFocus.lon], 14, { animate: false });
    if (initialFocus.siteId) {
      void loadZonesForSite(initialFocus.siteId);
    }
  }, [initialFocus, loadZonesForSite]);

  // Draw category-colored company circle markers & selected site polygon footprint
  useEffect(() => {
    const group = sitesLayerRef.current;
    const fpGroup = footprintLayerRef.current;
    if (!group || !fpGroup) return;

    group.clearLayers();
    fpGroup.clearLayers();

    if (selectedSite?.polygon && selectedSite.polygon.length >= 3) {
      const col = getCategoryColor(selectedSite.categoryGroup, isDark);
      L.polygon(selectedSite.polygon, {
        color: col,
        weight: 2.5,
        fillColor: col,
        fillOpacity: 0.18,
      }).addTo(fpGroup);
    }

    // Show incident reference pin when opened via Rit-HUD nearby warning
    if (initialFocus) {
      L.circleMarker([initialFocus.lat, initialFocus.lon], {
        radius: 14,
        color: isDark ? '#F1F2F4' : '#181A1F',
        weight: 2,
        dashArray: '4 3',
        fillColor: isDark ? '#F1F2F4' : '#181A1F',
        fillOpacity: 0.08,
      })
        .bindTooltip('Locatie van melding', { direction: 'top', offset: [0, -10] })
        .addTo(fpGroup);
    }

    const listToPlot = searchResults && searchResults.length > 0 ? [...sites, ...searchResults] : sites;
    const seen = new Set<string>();

    for (const site of listToPlot) {
      const key = site.siteId || site.id;
      if (seen.has(key)) continue;
      seen.add(key);

      const isSelected = selectedSite?.siteId === site.siteId && Boolean(site.siteId);
      const color = getCategoryColor(site.categoryGroup, isDark);

      if (isSelected) {
        L.circleMarker([site.lat, site.lon], {
          radius: 15,
          color,
          weight: 2,
          fillColor: color,
          fillOpacity: 0.22,
        }).addTo(group);
      }

      const marker = L.circleMarker([site.lat, site.lon], {
        radius: isSelected ? 8.5 : 6,
        color: isDark ? '#111317' : '#FFFFFF',
        weight: isSelected ? 2.5 : 1.75,
        fillColor: color,
        fillOpacity: 0.94,
      });

      marker.bindTooltip(`${site.name} (${site.categoryLabel})`, {
        direction: 'top',
        offset: [0, -6],
      });
      marker.on('click', () => {
        selectSite(site, false);
      });
      marker.addTo(group);
    }
  }, [sites, searchResults, selectedSite, isDark, initialFocus, selectSite]);

  const handleJump = (lat: number, lon: number, targetZoom: number) => {
    if (!mapRef.current) return;
    try {
      const size = mapRef.current.getSize();
      mapRef.current.setView([lat, lon], targetZoom, {
        animate: size.x > 0 && size.y > 0,
      });
    } catch {
      // Ignore transient map error
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchError('Typ minimaal 2 tekens van een bedrijfsnaam.');
      return;
    }
    setSearching(true);
    setSearchError(null);
    try {
      const res = await authFetch(`/api/rev?action=sites&q=${encodeURIComponent(q)}`);
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || 'Zoeken in REV mislukt.');
      }
      const data = (await res.json()) as { sites?: RevSiteItem[] };
      const list = Array.isArray(data.sites) ? data.sites : [];
      setSearchResults(list);
      if (list.length === 0) {
        setSearchError(`Geen geregistreerd bedrijf gevonden voor "${q}".`);
      } else if (list.length === 1) {
        selectSite(list[0], true);
      }
    } catch (err) {
      setSearchResults([]);
      setSearchError(err instanceof Error ? err.message : 'Zoeken in REV mislukt.');
    } finally {
      setSearching(false);
    }
  };

  const clearSearch = () => {
    setSearchQuery('');
    setSearchResults(null);
    setSearchError(null);
  };

  const groupedZones = useMemo(() => {
    const out: Record<'gifwolk' | 'explosie' | 'brand', RevZoneDetail[]> = {
      gifwolk: [],
      explosie: [],
      brand: [],
    };
    for (const z of zones) {
      out[z.zoneType].push(z);
    }
    return out;
  }, [zones]);

  return (
    <div className="min-h-dvh p112-bg p112-text pb-content-safe">
      {/* Header */}
      <header className="sticky top-0 z-30 p112-surface border-b p112-border px-3 py-2.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center px-3 py-2 min-h-[40px] rounded-xl p112-surface-variant p112-text text-xs sm:text-sm font-semibold whitespace-nowrap active:scale-[0.97] transition-transform"
        >
          ← Monitor
        </button>
        <div className="min-w-0 flex-1 text-center">
          <h1 className="text-sm sm:text-[15px] font-bold tracking-tight p112-text truncate">
            Risicokaart / GB
          </h1>
          <p className="text-[10px] sm:text-[11px] p112-text-muted truncate">
            Register Externe Veiligheidsrisico’s (REV)
          </p>
        </div>
        <a
          href="https://www.risicokaart.nl/"
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[40px] px-2.5 rounded-xl p112-surface-variant p112-text text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
        >
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Risicokaart.nl</span>
        </a>
      </header>

      <div className="max-w-7xl mx-auto px-4 pt-3 space-y-2.5">
        {/* Search bar */}
        <form onSubmit={handleSearch} className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-4 h-4 p112-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              maxLength={60}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Zoek bedrijf op naam in REV (bijv. Shell, Chemelot, DSM)…"
              className="w-full h-11 pl-9 pr-9 rounded-xl p112-surface border p112-border text-xs sm:text-sm p112-text placeholder:text-[var(--p112-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--p112-primary)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={clearSearch}
                aria-label="Zoekopdracht wissen"
                className="w-8 h-8 absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center justify-center p112-text-muted"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={searching}
            className="h-11 px-4 rounded-xl p112-primary-bg text-xs font-semibold whitespace-nowrap disabled:opacity-60"
          >
            {searching ? 'Zoeken…' : 'Zoek'}
          </button>
        </form>

        {searchError && (
          <div
            className="p112-surface border rounded-xl px-3 py-2 text-xs"
            style={{ borderColor: 'var(--p112-prio1)', color: 'var(--p112-prio1)' }}
          >
            {searchError}
          </div>
        )}

        {searchResults && searchResults.length > 0 && (
          <div className="p112-surface border p112-border rounded-2xl p-2.5 max-h-48 overflow-y-auto space-y-1">
            <div className="flex items-center justify-between px-1 pb-1 text-[11px] p112-text-muted">
              <span>{searchResults.length} resultaten in REV</span>
              <button type="button" onClick={clearSearch} className="font-semibold p112-text">
                Sluiten
              </button>
            </div>
            {searchResults.map((site) => (
              <button
                key={site.id}
                type="button"
                onClick={() => selectSite(site, true)}
                className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-[var(--p112-surface-variant)] flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold p112-text truncate">{site.name}</p>
                  <p className="text-[11px] p112-text-muted truncate">
                    {site.categoryLabel}
                    {site.operator && site.operator !== site.name ? ` · ${site.operator}` : ''}
                  </p>
                </div>
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: getCategoryColor(site.categoryGroup, isDark) }}
                />
              </button>
            ))}
          </div>
        )}

        {/* Quick-jump region buttons */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {QUICK_JUMPS.map((jump) => (
            <button
              key={jump.label}
              type="button"
              onClick={() => handleJump(jump.lat, jump.lon, jump.zoom)}
              className="shrink-0 h-8 px-3 rounded-xl p112-surface border p112-border text-[11px] font-semibold p112-text hover:bg-[var(--p112-surface-variant)] whitespace-nowrap active:scale-[0.97] transition-transform"
            >
              {jump.label}
            </button>
          ))}
        </div>

        {/* WMS Zone Toggle Chips + Collapsible Legend Toggle */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            {WMS_LAYERS.map((def) => {
              const active = enabledZones[def.key];
              const col = isDark ? def.darkColor : def.color;
              const Icon = def.icon;
              return (
                <button
                  key={def.key}
                  type="button"
                  onClick={() => setEnabledZones((prev) => ({ ...prev, [def.key]: !prev[def.key] }))}
                  aria-pressed={active}
                  className={`h-8 px-3 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 whitespace-nowrap active:scale-[0.97] transition-all ${
                    active ? 'p112-surface p112-text' : 'p112-surface-variant p112-text-muted opacity-65'
                  }`}
                  style={{ borderColor: active ? col : 'var(--p112-outline)' }}
                >
                  <Icon className="w-3.5 h-3.5" style={{ color: active ? col : undefined }} aria-hidden="true" />
                  {def.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setLegendOpen((v) => !v)}
            aria-expanded={legendOpen}
            className="h-8 px-3 rounded-xl p112-surface-variant border p112-border text-[11px] font-semibold p112-text inline-flex items-center gap-1 whitespace-nowrap"
          >
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            Legenda
            {legendOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* Collapsible Legend */}
        {legendOpen && (
          <div className="p112-surface border p112-border rounded-2xl p-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold p112-text-muted uppercase tracking-wide">
                Aandachtsgebieden (WMS)
              </p>
              {WMS_LAYERS.map((def) => (
                <div key={def.key} className="flex items-center gap-2">
                  <span
                    className="w-3 h-3 rounded-sm shrink-0"
                    style={{ backgroundColor: isDark ? def.darkColor : def.color, opacity: 0.75 }}
                  />
                  <span className="p112-text">{def.label}aandachtsgebied</span>
                </div>
              ))}
            </div>
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold p112-text-muted uppercase tracking-wide">
                Bedrijfscategorieën (WFS)
              </p>
              {SITE_CATEGORIES.map((cat) => (
                <div key={cat.group} className="flex items-center gap-2">
                  <span
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ backgroundColor: isDark ? cat.darkColor : cat.color }}
                  />
                  <span className="p112-text">{cat.label}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Map + Selected Site Detail Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Interactive Map */}
          <div className="lg:col-span-8 p112-surface border p112-border rounded-2xl overflow-hidden">
            <div className="px-3 py-2 border-b p112-border flex items-center justify-between gap-2 text-[11px] p112-text-muted">
              <span className="inline-flex items-center gap-1.5 truncate">
                <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {zoom < MIN_SITE_ZOOM
                  ? `Zoom verder in (niveau ${MIN_SITE_ZOOM}+) om bedrijven in beeld te laden`
                  : loadingSites
                    ? 'REV-bedrijven laden…'
                    : `${sites.length} bedrijven in beeld`}
              </span>
              <span className="font-mono-data shrink-0">Zoom {zoom}</span>
            </div>
            {sitesError && (
              <div
                className="px-3 py-1.5 border-b p112-border text-[11px]"
                style={{ color: 'var(--p112-prio1)' }}
              >
                {sitesError}
              </div>
            )}
            <div
              ref={containerRef}
              className="p112-map-tiles w-full h-[55dvh] min-h-[340px] max-h-[680px]"
              aria-label="Interactieve landelijke Risicokaart en GB met REV-lagen"
            />
          </div>

          {/* Site Detail Panel */}
          <div className="lg:col-span-4 space-y-3">
            {!selectedSite ? (
              <section className="p112-surface border p112-border rounded-2xl p-4 space-y-2.5">
                <div className="flex items-start gap-2.5">
                  <Info className="w-4 h-4 p112-text-muted shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1.5">
                    <h2 className="text-xs font-bold p112-text">Selecteer een bedrijf op de kaart</h2>
                    <p className="text-xs p112-text-muted leading-relaxed">
                      Zoom in naar een industriegebied of gebruik de snelknoppen (bijv. Rotterdam-Rijnmond of Moerdijk) en tik op een markering om de officiële REV-aandachtsgebieden en maatgevende stoffen te bekijken.
                    </p>
                  </div>
                </div>
                <div className="pt-2 border-t p112-border text-[11px] p112-text-muted leading-relaxed">
                  Alle kaartlagen en bedrijfsgegevens komen rechtstreeks uit het publieke Register Externe Veiligheidsrisico’s (rev-portaal.nl).
                </div>
              </section>
            ) : (
              <section className="p112-surface border p112-border rounded-2xl p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold p112-text-muted">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: getCategoryColor(selectedSite.categoryGroup, isDark) }}
                      />
                      <span>{selectedSite.categoryLabel}</span>
                    </div>
                    <h2 className="text-sm font-bold p112-text mt-1 leading-snug break-words">
                      {selectedSite.name}
                    </h2>
                    {selectedSite.operator && selectedSite.operator !== selectedSite.name && (
                      <p className="text-xs p112-text-muted mt-0.5">{selectedSite.operator}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSite(null);
                      setZones([]);
                    }}
                    aria-label="Sluit bedrijfsdetails"
                    className="w-8 h-8 rounded-xl p112-surface-variant flex items-center justify-center p112-text-muted shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {(selectedSite.activities || selectedSite.description || selectedSite.labels) && (
                  <dl className="divide-y divide-[var(--p112-outline)] text-xs">
                    {selectedSite.activities && (
                      <div className="py-1.5">
                        <dt className="text-[11px] p112-text-muted">Activiteiten</dt>
                        <dd className="p112-text mt-0.5 break-words">{selectedSite.activities}</dd>
                      </div>
                    )}
                    {selectedSite.description && (
                      <div className="py-1.5">
                        <dt className="text-[11px] p112-text-muted">Locatie</dt>
                        <dd className="p112-text mt-0.5 break-words">{selectedSite.description}</dd>
                      </div>
                    )}
                    {selectedSite.labels && (
                      <div className="py-1.5">
                        <dt className="text-[11px] p112-text-muted">Labels</dt>
                        <dd className="p112-text mt-0.5 break-words">{selectedSite.labels}</dd>
                      </div>
                    )}
                  </dl>
                )}

                {/* External Links */}
                <div className="flex flex-wrap gap-2 pt-1">
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${selectedSite.lat},${selectedSite.lon}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 min-w-[130px] min-h-[38px] px-3 rounded-xl p112-primary-bg text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                    Route in Maps
                  </a>
                  <a
                    href="https://www.risicokaart.nl/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] px-3 rounded-xl p112-surface-variant p112-text text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    Risicokaart.nl
                  </a>
                </div>

                {/* Official Zones & Substances */}
                <div className="pt-2.5 border-t p112-border space-y-2.5">
                  <h3 className="text-xs font-bold p112-text">
                    Geregistreerde aandachtsgebieden & stoffen
                  </h3>
                  {loadingZones ? (
                    <p className="text-xs p112-text-muted">Gegevens ophalen uit REV…</p>
                  ) : zonesError ? (
                    <p className="text-xs" style={{ color: 'var(--p112-prio1)' }}>
                      {zonesError}
                    </p>
                  ) : zones.length === 0 ? (
                    <p className="text-xs p112-text-muted leading-relaxed">
                      Voor deze locatie zijn geen aanvullende aandachtsgebieden met stofgegevens openbaar geregistreerd in het REV.
                    </p>
                  ) : (
                    WMS_LAYERS.map((def) => {
                      const list = groupedZones[def.key];
                      if (list.length === 0) return null;
                      const col = isDark ? def.darkColor : def.color;
                      const Icon = def.icon;
                      return (
                        <div key={def.key} className="space-y-1.5">
                          <p
                            className="text-[11px] font-bold inline-flex items-center gap-1.5"
                            style={{ color: col }}
                          >
                            <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                            {def.label} ({list.length})
                          </p>
                          {list.map((z) => (
                            <div
                              key={z.id}
                              className="p112-surface-variant border p112-border rounded-xl p-2.5 text-[11px] space-y-1"
                            >
                              {z.activity && (
                                <p className="font-semibold p112-text">{z.activity}</p>
                              )}
                              {z.substanceCategory && (
                                <p className="p112-text">
                                  <span className="p112-text-muted">Categorie: </span>
                                  {z.substanceCategory}
                                </p>
                              )}
                              {z.substanceName ? (
                                <p className="p112-text">
                                  <span className="p112-text-muted">Maatgevende stof: </span>
                                  <span className="font-semibold">{z.substanceName}</span>
                                </p>
                              ) : (
                                <p className="p112-text-muted italic">
                                  Geen specifieke stofnaam openbaar geregistreerd in REV.
                                </p>
                              )}
                              <div className="flex flex-wrap gap-x-3 gap-y-0.5 pt-0.5 p112-text-muted font-mono-data">
                                {z.distance && <span>Afstand: {z.distance} m</span>}
                                {z.bleve !== null && (
                                  <span>BLEVE: {z.bleve ? 'Ja' : 'Nee'}</span>
                                )}
                                {z.fireType && <span>Brandtype: {z.fireType}</span>}
                              </div>
                            </div>
                          ))}
                        </div>
                      );
                    })
                  )}
                </div>

                {selectedSite.siteId && (
                  <p className="text-[10px] font-mono-data p112-text-muted pt-1 border-t p112-border break-all">
                    ID: {selectedSite.siteId}
                  </p>
                )}
              </section>
            )}

            {/* Honest data source notice */}
            <div className="p112-surface border p112-border rounded-2xl p-3 flex items-start gap-2 text-[11px] p112-text-muted">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Bron: publieke overheidsdata van het Register Externe Veiligheidsrisico’s (REV). Indicatieve weergave — niet gebruiken als vervanging voor officiële bevelen of operationele systemen.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
