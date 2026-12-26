import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Flame,
  Layers,
  MapPin,
  Navigation,
  RotateCcw,
  Search,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import { authFetch } from '../lib/apiFetch';
import {
  createBaseTileLayer,
  ensureLeafletZoomGuard,
  getBaseTileUrl,
  safeRemoveLeafletMap,
} from '../lib/leafletSafe';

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
  livestreamMode?: boolean;
  livestreamLabel?: string;
}

const REV_WMS_URL = 'https://rev-portaal.nl/geoserver/wms';
const MIN_SITE_ZOOM = 11;
const DEFAULT_ZONE_OPACITY = 0.38;

type ZoneKey = 'gifwolk' | 'explosie' | 'brand';
type CatGroup = RevSiteItem['categoryGroup'];

const WMS_LAYERS: Array<{
  key: ZoneKey;
  label: string;
  layerName: string;
  color: string;
  darkColor: string;
  icon: typeof Wind;
}> = [
  {
    key: 'gifwolk',
    label: 'Gifwolk',
    layerName: 'rev_public:ev_gifwolkaandachtsgebieden',
    color: '#059669',
    darkColor: '#34D399',
    icon: Wind,
  },
  {
    key: 'explosie',
    label: 'Explosie',
    layerName: 'rev_public:ev_explosieaandachtsgebieden',
    color: '#EA580C',
    darkColor: '#FB923C',
    icon: Zap,
  },
  {
    key: 'brand',
    label: 'Brand',
    layerName: 'rev_public:ev_brandaandachtsgebieden',
    color: '#DC2626',
    darkColor: '#F87171',
    icon: Flame,
  },
];

const SITE_CATEGORIES: Array<{
  group: CatGroup;
  label: string;
  shortLabel: string;
  color: string;
  darkColor: string;
  radius: number;
  selectedRadius: number;
}> = [
  { group: 'seveso', label: 'Seveso-bedrijf', shortLabel: 'Seveso', color: '#DC2626', darkColor: '#F87171', radius: 7.5, selectedRadius: 10 },
  { group: 'storage', label: 'Opslag / brandstoffen / gas', shortLabel: 'Opslag/gas', color: '#EA580C', darkColor: '#FB923C', radius: 6, selectedRadius: 8.5 },
  { group: 'gas', label: 'Aardgas / mijnbouw', shortLabel: 'Aardgas', color: '#2563EB', darkColor: '#60A5FA', radius: 5.5, selectedRadius: 8 },
  { group: 'other', label: 'Overige risicobronnen', shortLabel: 'Overig', color: '#64748B', darkColor: '#94A3B8', radius: 4.5, selectedRadius: 7 },
];

const QUICK_JUMPS: Array<{ label: string; region: string; lat: number; lon: number; zoom: number }> = [
  { label: 'Rotterdam-Rijnmond', region: 'Zuid-Holland', lat: 51.895, lon: 4.28, zoom: 12 },
  { label: 'Moerdijk', region: 'Noord-Brabant', lat: 51.682, lon: 4.595, zoom: 13 },
  { label: 'Chemelot / Geleen', region: 'Limburg', lat: 50.975, lon: 5.798, zoom: 13 },
  { label: 'Amsterdam Westpoort', region: 'Noord-Holland', lat: 52.405, lon: 4.785, zoom: 12 },
  { label: 'IJmuiden', region: 'Noord-Holland', lat: 52.468, lon: 4.618, zoom: 13 },
  { label: 'Vlissingen-Oost', region: 'Zeeland', lat: 51.454, lon: 3.686, zoom: 13 },
  { label: 'Delfzijl / Eemshaven', region: 'Groningen', lat: 53.374, lon: 6.892, zoom: 12 },
  { label: 'Dordrecht / Zwijndrecht', region: 'Zuid-Holland', lat: 51.812, lon: 4.652, zoom: 13 },
];

function getCategoryDef(group: CatGroup) {
  return SITE_CATEGORIES.find((c) => c.group === group) || SITE_CATEGORIES[3];
}

function getCategoryColor(group: CatGroup, isDark: boolean): string {
  const found = getCategoryDef(group);
  return isDark ? found.darkColor : found.color;
}

export function RiskMapView({
  isDark,
  onBack,
  initialFocus,
  livestreamMode = false,
  livestreamLabel,
}: RiskMapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseTileRef = useRef<L.TileLayer | null>(null);
  const detailPanelRef = useRef<HTMLDivElement | null>(null);
  const wmsRefs = useRef<Record<ZoneKey, L.TileLayer.WMS | null>>({
    gifwolk: null,
    explosie: null,
    brand: null,
  });
  const sitesLayerRef = useRef<L.LayerGroup | null>(null);
  const footprintLayerRef = useRef<L.LayerGroup | null>(null);
  const loadAbortRef = useRef<AbortController | null>(null);
  const fetchTimerRef = useRef<number | null>(null);
  const appliedFocusKeyRef = useRef<string>('');

  const [enabledZones, setEnabledZones] = useState<Record<ZoneKey, boolean>>({
    gifwolk: true,
    explosie: true,
    brand: true,
  });
  const [zoneOpacity, setZoneOpacity] = useState<number>(DEFAULT_ZONE_OPACITY);
  const [enabledCategories, setEnabledCategories] = useState<Record<CatGroup, boolean>>({
    seveso: true,
    storage: true,
    gas: true,
    other: true,
  });

  const [layersPanelOpen, setLayersPanelOpen] = useState(false);
  const [regionsOpen, setRegionsOpen] = useState(false);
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
  const [expandedZoneGroups, setExpandedZoneGroups] = useState<Record<ZoneKey, boolean>>({
    gifwolk: true,
    explosie: true,
    brand: true,
  });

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
      setRegionsOpen(false);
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
      if (window.innerWidth < 1024) {
        window.setTimeout(() => {
          detailPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 120);
      }
    },
    [loadZonesForSite]
  );

  const loadSitesInViewport = useCallback(
    async (map: L.Map) => {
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

      if (maxLat - minLat > 0.78 || maxLon - minLon > 1.18) {
        setSitesError('Zoom verder in om bedrijfslocaties in beeld te laden.');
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
    },
    [initialFocus?.siteId, selectSite]
  );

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
      preferCanvas: false,
    });

    // Dedicated panes so dark-mode base-map styling never inverts or blanks REV risk overlays
    const osmPane = map.createPane('osmBase');
    osmPane.style.zIndex = '200';
    const wmsPane = map.createPane('revWms');
    wmsPane.style.zIndex = '250';

    const osmLayer = createBaseTileLayer(isDark, {
      pane: 'osmBase',
      attributionSuffix: 'Data: REV (rev-portaal.nl)',
    }).addTo(map);
    baseTileRef.current = osmLayer;

    for (const def of WMS_LAYERS) {
      const wms = L.tileLayer.wms(REV_WMS_URL, {
        pane: 'revWms',
        layers: def.layerName,
        format: 'image/png',
        transparent: true,
        version: '1.1.1',
        opacity: DEFAULT_ZONE_OPACITY,
        maxZoom: 18,
        keepBuffer: 3,
        updateWhenIdle: false,
        updateWhenZooming: false,
        attribution: 'REV',
      });
      wms.addTo(map);
      wmsRefs.current[def.key] = wms;
    }

    footprintLayerRef.current = L.layerGroup().addTo(map);
    sitesLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const scheduleLoad = (delayMs = 350) => {
      if (fetchTimerRef.current) window.clearTimeout(fetchTimerRef.current);
      fetchTimerRef.current = window.setTimeout(() => {
        if (mapRef.current === map) {
          void loadSitesInViewport(map);
        }
      }, delayMs);
    };

    const safeInvalidate = (forceRedraw = false) => {
      if (mapRef.current !== map) return;
      try {
        map.invalidateSize({ animate: false, pan: false, debounceMoveend: true });
        if (forceRedraw) {
          osmLayer.redraw();
          for (const def of WMS_LAYERS) {
            const wms = wmsRefs.current[def.key];
            if (wms && map.hasLayer(wms)) wms.redraw();
          }
        }
      } catch {
        // Ignore if unmounted
      }
    };

    const onMoveOrZoom = () => scheduleLoad(300);
    map.on('moveend zoomend', onMoveOrZoom);

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && containerRef.current
        ? new ResizeObserver(() => safeInvalidate(false))
        : null;
    if (resizeObserver && containerRef.current) {
      resizeObserver.observe(containerRef.current);
    }

    // Staggered settle passes so tiles and markers always fill the frame after view transitions
    const rafId = window.requestAnimationFrame(() => safeInvalidate(false));
    const settle1 = window.setTimeout(() => {
      safeInvalidate(true);
      if (mapRef.current === map) {
        void loadSitesInViewport(map);
      }
    }, 180);
    const settle2 = window.setTimeout(() => {
      safeInvalidate(true);
    }, 650);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(settle1);
      window.clearTimeout(settle2);
      if (resizeObserver) resizeObserver.disconnect();
      if (fetchTimerRef.current) window.clearTimeout(fetchTimerRef.current);
      if (loadAbortRef.current) loadAbortRef.current.abort();
      mapRef.current = null;
      baseTileRef.current = null;
      sitesLayerRef.current = null;
      footprintLayerRef.current = null;
      wmsRefs.current = { gifwolk: null, explosie: null, brand: null };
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

  // Update WMS opacity cleanly
  useEffect(() => {
    for (const def of WMS_LAYERS) {
      const layer = wmsRefs.current[def.key];
      if (layer) layer.setOpacity(zoneOpacity);
    }
  }, [zoneOpacity]);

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

  // Count companies per category in current viewport
  const categoryCounts = useMemo(() => {
    const counts: Record<CatGroup, number> = { seveso: 0, storage: 0, gas: 0, other: 0 };
    for (const s of sites) {
      counts[s.categoryGroup] = (counts[s.categoryGroup] || 0) + 1;
    }
    return counts;
  }, [sites]);

  const visibleSitesCount = useMemo(() => {
    const combined = searchResults && searchResults.length > 0 ? [...sites, ...searchResults] : sites;
    const seen = new Set<string>();
    let count = 0;
    for (const site of combined) {
      const key = site.siteId || site.id;
      if (seen.has(key)) continue;
      seen.add(key);
      const isSelected = selectedSite?.siteId === site.siteId && Boolean(site.siteId);
      if (enabledCategories[site.categoryGroup] || isSelected) count += 1;
    }
    return count;
  }, [sites, searchResults, enabledCategories, selectedSite]);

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
        fillOpacity: 0.16,
      }).addTo(fpGroup);
    }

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

    // Draw lower-priority markers first so Seveso & selected markers sit cleanly on top
    const order: Record<CatGroup, number> = { other: 0, gas: 1, storage: 2, seveso: 3 };
    const sorted = [...listToPlot].sort((a, b) => order[a.categoryGroup] - order[b.categoryGroup]);

    for (const site of sorted) {
      const key = site.siteId || site.id;
      if (seen.has(key)) continue;
      seen.add(key);

      const isSelected = selectedSite?.siteId === site.siteId && Boolean(site.siteId);
      if (!enabledCategories[site.categoryGroup] && !isSelected) continue;

      const def = getCategoryDef(site.categoryGroup);
      const color = isDark ? def.darkColor : def.color;

      if (isSelected) {
        L.circleMarker([site.lat, site.lon], {
          radius: 16,
          color,
          weight: 2,
          fillColor: color,
          fillOpacity: 0.2,
        }).addTo(group);
      }

      const marker = L.circleMarker([site.lat, site.lon], {
        radius: isSelected ? def.selectedRadius : def.radius,
        color: isDark ? '#111317' : '#FFFFFF',
        weight: isSelected ? 2.5 : 1.5,
        fillColor: color,
        fillOpacity: isSelected ? 1 : site.categoryGroup === 'other' ? 0.8 : 0.94,
      });

      marker.bindTooltip(`${site.name} · ${def.shortLabel}`, {
        direction: 'top',
        offset: [0, -6],
      });
      marker.on('click', () => {
        selectSite(site, false);
      });
      marker.addTo(group);
    }
  }, [sites, searchResults, selectedSite, isDark, initialFocus, selectSite, enabledCategories]);

  const handleJump = (lat: number, lon: number, targetZoom: number) => {
    setRegionsOpen(false);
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
    setRegionsOpen(false);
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
    const out: Record<ZoneKey, RevZoneDetail[]> = {
      gifwolk: [],
      explosie: [],
      brand: [],
    };
    for (const z of zones) {
      out[z.zoneType].push(z);
    }
    return out;
  }, [zones]);

  const activeFilterCount =
    SITE_CATEGORIES.filter((c) => !enabledCategories[c.group]).length +
    WMS_LAYERS.filter((l) => !enabledZones[l.key]).length;

  return (
    <div className="min-h-dvh p112-bg p112-text pb-content-safe">
      {/* Compact sticky header — always looks identical to normal app */}
      <header className="sticky top-0 z-30 p112-surface border-b p112-border px-3 py-2 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={livestreamMode ? undefined : onBack}
          className="inline-flex items-center px-3 py-1.5 min-h-[38px] rounded-xl p112-surface-variant p112-text text-xs sm:text-sm font-semibold whitespace-nowrap active:scale-[0.97] transition-transform"
        >
          ← Monitor
        </button>
        <div className="min-w-0 flex-1 text-center">
          <h1 className="text-sm sm:text-[15px] font-bold tracking-tight p112-text truncate">
            Risicokaart / REV
          </h1>
          <p className="text-[10px] p112-text-muted truncate">
            {livestreamMode && livestreamLabel
              ? `Bij melding: ${livestreamLabel}`
              : 'Gevaarlijke stoffen & aandachtsgebieden'}
          </p>
        </div>
        {livestreamMode ? (
          <span
            aria-hidden="true"
            className="min-h-[38px] px-2.5 rounded-xl p112-surface-variant p112-text text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Risicokaart.nl</span>
          </span>
        ) : (
          <a
            href="https://www.risicokaart.nl/"
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[38px] px-2.5 rounded-xl p112-surface-variant p112-text text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Risicokaart.nl</span>
          </a>
        )}
      </header>

      <div className="max-w-7xl mx-auto px-3 sm:px-4 pt-3 space-y-2.5">
        {/* Streamlined Search + Regio's (always visible so viewers see the real app) */}
        <div className="flex items-center gap-2">
          <form onSubmit={handleSearch} className="flex-1 min-w-0 flex items-center gap-1.5">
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
                placeholder="Zoek bedrijf (bijv. Shell, Chemelot)…"
                className="w-full h-10 pl-9 pr-8 rounded-xl p112-surface border p112-border text-xs sm:text-sm p112-text placeholder:text-[var(--p112-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--p112-primary)]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={clearSearch}
                  aria-label="Zoekopdracht wissen"
                  className="w-7 h-7 absolute right-1 top-1/2 -translate-y-1/2 flex items-center justify-center p112-text-muted"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={searching}
              className="h-10 px-3.5 rounded-xl p112-primary-bg text-xs font-semibold whitespace-nowrap disabled:opacity-60"
            >
              {searching ? '…' : 'Zoek'}
            </button>
          </form>

          <button
            type="button"
            onClick={() => {
              setRegionsOpen((v) => !v);
              setLayersPanelOpen(false);
            }}
            aria-expanded={regionsOpen}
            className={`h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap active:scale-[0.97] transition-transform ${
              regionsOpen
                ? 'p112-primary-bg border-transparent'
                : 'p112-surface p112-border p112-text'
            }`}
          >
            <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden xs:inline sm:inline">Regio’s</span>
            {regionsOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* Collapsible Region Picker */}
        {regionsOpen && (
          <div className="p112-surface border p112-border rounded-2xl p-2.5 grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {QUICK_JUMPS.map((jump) => (
              <button
                key={jump.label}
                type="button"
                onClick={() => handleJump(jump.lat, jump.lon, jump.zoom)}
                className="text-left px-3 py-2 rounded-xl p112-surface-variant hover:opacity-90 active:scale-[0.98] transition-transform"
              >
                <p className="text-xs font-semibold p112-text truncate">{jump.label}</p>
                <p className="text-[10px] p112-text-muted truncate">{jump.region}</p>
              </button>
            ))}
          </div>
        )}

        {searchError && (
          <div
            className="p112-surface border rounded-xl px-3 py-2 text-xs"
            style={{ borderColor: 'var(--p112-prio1)', color: 'var(--p112-prio1)' }}
          >
            {searchError}
          </div>
        )}

        {searchResults && searchResults.length > 0 && (
          <div className="p112-surface border p112-border rounded-2xl p-2 max-h-44 overflow-y-auto space-y-1">
            <div className="flex items-center justify-between px-1.5 pb-1 text-[11px] p112-text-muted">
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

        {/* Single clean layer bar: 3 zone toggles + combined Lagen & filter panel */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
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
                  className={`h-8 px-2.5 rounded-xl text-[11px] sm:text-xs font-semibold border inline-flex items-center gap-1.5 whitespace-nowrap active:scale-[0.97] transition-all shrink-0 ${
                    active ? 'p112-surface p112-text' : 'p112-surface-variant p112-text-muted opacity-55'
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
            onClick={() => {
              setLayersPanelOpen((v) => !v);
              setRegionsOpen(false);
            }}
            aria-expanded={layersPanelOpen}
            className="h-8 px-2.5 rounded-xl p112-surface border p112-border text-[11px] font-semibold p112-text inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Filter & legenda</span>
            {activeFilterCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-md p112-primary-bg text-[10px] leading-none font-bold">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>

        {/* Combined Filter, Opacity & Legend Drawer */}
        {layersPanelOpen && (
          <div className="p112-surface border p112-border rounded-2xl p-3 space-y-3 text-xs">
            {/* Opacity Slider */}
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="rev-opacity-slider" className="text-[11px] font-semibold p112-text whitespace-nowrap">
                Helderheid zones
              </label>
              <div className="flex items-center gap-2 flex-1 max-w-[260px]">
                <input
                  id="rev-opacity-slider"
                  type="range"
                  min={0.15}
                  max={0.75}
                  step={0.05}
                  value={zoneOpacity}
                  onChange={(e) => setZoneOpacity(Number(e.target.value))}
                  className="w-full accent-[var(--p112-primary)]"
                />
                <span className="text-[11px] font-mono-data p112-text-muted w-9 text-right">
                  {Math.round(zoneOpacity * 100)}%
                </span>
              </div>
            </div>

            {/* Category filter chips (clickable legend!) */}
            <div className="pt-2 border-t p112-border space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-bold p112-text-muted uppercase tracking-wide">
                  Bedrijfscategorieën (tik om te filteren)
                </p>
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setEnabledCategories({ seveso: true, storage: true, gas: true, other: true });
                      setEnabledZones({ gifwolk: true, explosie: true, brand: true });
                      setZoneOpacity(DEFAULT_ZONE_OPACITY);
                    }}
                    className="text-[11px] font-semibold p112-text inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Alles tonen
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {SITE_CATEGORIES.map((cat) => {
                  const active = enabledCategories[cat.group];
                  const col = isDark ? cat.darkColor : cat.color;
                  return (
                    <button
                      key={cat.group}
                      type="button"
                      onClick={() =>
                        setEnabledCategories((prev) => ({ ...prev, [cat.group]: !prev[cat.group] }))
                      }
                      aria-pressed={active}
                      className={`px-2.5 py-2 rounded-xl border text-left flex items-center justify-between gap-2 transition-opacity ${
                        active ? 'p112-surface-variant opacity-100' : 'p112-bg opacity-45'
                      }`}
                      style={{ borderColor: active ? col : 'var(--p112-outline)' }}
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: col }}
                        />
                        <span className="text-[11px] font-semibold p112-text truncate">{cat.shortLabel}</span>
                      </span>
                      {zoom >= MIN_SITE_ZOOM && (
                        <span className="text-[10px] font-mono-data p112-text-muted shrink-0">
                          {categoryCounts[cat.group]}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Map + Selected Site Detail Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
          {/* Interactive Map */}
          <div className="lg:col-span-8 p112-surface border p112-border rounded-2xl overflow-hidden relative">
            <div
              ref={containerRef}
              className="p112-map-tiles w-full h-[62dvh] min-h-[380px] max-h-[760px]"
              aria-label="Interactieve landelijke Risicokaart en GB met REV-lagen"
            />

            {/* Compact floating status overlay (bottom-left above attribution) */}
            <div className="pointer-events-none absolute left-2.5 bottom-7 z-[400] max-w-[calc(100%-20px)] flex flex-col gap-1 items-start">
              {sitesError && (
                <div
                  className="pointer-events-auto px-2.5 py-1 rounded-lg border text-[11px] font-medium shadow-sm p112-surface"
                  style={{ borderColor: 'var(--p112-prio1)', color: 'var(--p112-prio1)' }}
                >
                  {sitesError}
                </div>
              )}
              <div className="px-2.5 py-1 rounded-lg border p112-border p112-surface/95 backdrop-blur-sm text-[11px] p112-text-muted shadow-sm inline-flex items-center gap-1.5">
                <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {zoom < MIN_SITE_ZOOM
                    ? `Zoom in (niveau ${MIN_SITE_ZOOM}+) of kies een regio`
                    : loadingSites
                      ? 'Bedrijven laden…'
                      : `${visibleSitesCount} bedrijven in beeld`}
                </span>
              </div>
            </div>

            {/* Quick reset-to-NL button when zoomed in */}
            {zoom > 8 && (
              <button
                type="button"
                onClick={() => handleJump(52.15, 5.29, 7)}
                className="absolute right-2.5 top-2.5 z-[400] h-8 px-2.5 rounded-lg p112-surface/95 backdrop-blur-sm border p112-border text-[11px] font-semibold p112-text shadow-sm inline-flex items-center gap-1 active:scale-[0.97] transition-transform"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                Heel NL
              </button>
            )}
          </div>

          {/* Site Detail Panel */}
          <div ref={detailPanelRef} className="lg:col-span-4 space-y-2.5">
            {!selectedSite ? (
              <section className="p112-surface border p112-border rounded-2xl p-4 space-y-3">
                <div>
                  <h2 className="text-sm font-bold p112-text">Snel naar industriegebied</h2>
                  <p className="text-xs p112-text-muted mt-0.5 leading-relaxed">
                    Kies een gebied om direct bedrijven en risicozones te bekijken, of tik op een stip op de kaart.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {QUICK_JUMPS.slice(0, 6).map((jump) => (
                    <button
                      key={jump.label}
                      type="button"
                      onClick={() => handleJump(jump.lat, jump.lon, jump.zoom)}
                      className="text-left px-2.5 py-2 rounded-xl p112-surface-variant hover:opacity-90 active:scale-[0.98] transition-transform"
                    >
                      <p className="text-[11px] font-semibold p112-text truncate">{jump.label}</p>
                      <p className="text-[10px] p112-text-muted truncate">{jump.region}</p>
                    </button>
                  ))}
                </div>
                <div className="pt-2 border-t p112-border flex items-start gap-2 text-[11px] p112-text-muted">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Officiële publieke REV-data (rev-portaal.nl). Indicatieve weergave.
                  </span>
                </div>
              </section>
            ) : (
              <section className="p112-surface border p112-border rounded-2xl overflow-hidden">
                {/* Colored top header stripe */}
                <div
                  className="p-4 border-b p112-border"
                  style={{
                    borderTop: `3px solid ${getCategoryColor(selectedSite.categoryGroup, isDark)}`,
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p
                        className="text-[11px] font-bold inline-flex items-center gap-1.5"
                        style={{ color: getCategoryColor(selectedSite.categoryGroup, isDark) }}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: getCategoryColor(selectedSite.categoryGroup, isDark) }}
                        />
                        {selectedSite.categoryLabel}
                      </p>
                      <h2 className="text-sm sm:text-[15px] font-bold p112-text mt-1 leading-snug break-words">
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

                  {/* Quick Summary Counts of Registered Risk Zones */}
                  {!loadingZones && zones.length > 0 && (
                    <div className="grid grid-cols-3 gap-1.5 mt-3">
                      {WMS_LAYERS.map((def) => {
                        const count = groupedZones[def.key].length;
                        const col = isDark ? def.darkColor : def.color;
                        const Icon = def.icon;
                        return (
                          <div
                            key={def.key}
                            className={`rounded-xl px-2 py-1.5 border text-center ${
                              count > 0 ? 'p112-surface-variant' : 'opacity-40'
                            }`}
                            style={{ borderColor: count > 0 ? col : 'var(--p112-outline)' }}
                          >
                            <Icon
                              className="w-3.5 h-3.5 mx-auto"
                              style={{ color: count > 0 ? col : undefined }}
                              aria-hidden="true"
                            />
                            <p className="text-[11px] font-bold p112-text mt-0.5">{count}</p>
                            <p className="text-[10px] p112-text-muted leading-none">{def.label}</p>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Actions — visually identical in livestream, external navigation disabled */}
                  <div className="flex gap-2 mt-3">
                    {livestreamMode ? (
                      <button
                        type="button"
                        aria-disabled="true"
                        className="flex-1 min-h-[38px] px-3 rounded-xl p112-primary-bg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-default"
                      >
                        <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                        Route in Maps
                      </button>
                    ) : (
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${selectedSite.lat},${selectedSite.lon}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 min-h-[38px] px-3 rounded-xl p112-primary-bg text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                      >
                        <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                        Route in Maps
                      </a>
                    )}
                    {livestreamMode ? (
                      <span
                        aria-disabled="true"
                        className="min-h-[38px] px-3 rounded-xl p112-surface-variant p112-text text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-default"
                      >
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        REV
                      </span>
                    ) : (
                      <a
                        href="https://www.risicokaart.nl/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[38px] px-3 rounded-xl p112-surface-variant p112-text text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        REV
                      </a>
                    )}
                  </div>
                </div>

                {/* Details Body */}
                <div className="p-4 space-y-3 max-h-[52dvh] overflow-y-auto">
                  {(selectedSite.activities || selectedSite.description) && (
                    <dl className="space-y-1.5 text-xs">
                      {selectedSite.activities && (
                        <div>
                          <dt className="text-[10px] uppercase tracking-wide font-bold p112-text-muted">
                            Activiteiten
                          </dt>
                          <dd className="p112-text mt-0.5 break-words">{selectedSite.activities}</dd>
                        </div>
                      )}
                      {selectedSite.description && (
                        <div>
                          <dt className="text-[10px] uppercase tracking-wide font-bold p112-text-muted">
                            Locatie
                          </dt>
                          <dd className="p112-text mt-0.5 break-words">{selectedSite.description}</dd>
                        </div>
                      )}
                    </dl>
                  )}

                  {/* Official Zones & Substances grouped cleanly */}
                  <div className="pt-2.5 border-t p112-border space-y-2">
                    <h3 className="text-[11px] font-bold uppercase tracking-wide p112-text-muted">
                      Risicozones & stoffen
                    </h3>
                    {loadingZones ? (
                      <p className="text-xs p112-text-muted">Gegevens ophalen uit REV…</p>
                    ) : zonesError ? (
                      <p className="text-xs" style={{ color: 'var(--p112-prio1)' }}>
                        {zonesError}
                      </p>
                    ) : zones.length === 0 ? (
                      <p className="text-xs p112-text-muted leading-relaxed">
                        Geen aanvullende aandachtsgebieden met stofgegevens openbaar geregistreerd.
                      </p>
                    ) : (
                      WMS_LAYERS.map((def) => {
                        const list = groupedZones[def.key];
                        if (list.length === 0) return null;
                        const col = isDark ? def.darkColor : def.color;
                        const Icon = def.icon;
                        const isOpen = expandedZoneGroups[def.key];
                        return (
                          <div key={def.key} className="space-y-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedZoneGroups((prev) => ({ ...prev, [def.key]: !prev[def.key] }))
                              }
                              className="w-full flex items-center justify-between py-1 text-left"
                            >
                              <span
                                className="text-xs font-bold inline-flex items-center gap-1.5"
                                style={{ color: col }}
                              >
                                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                                {def.label} ({list.length})
                              </span>
                              {isOpen ? (
                                <ChevronUp className="w-3.5 h-3.5 p112-text-muted" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5 p112-text-muted" />
                              )}
                            </button>
                            {isOpen && (
                              <div className="space-y-1.5">
                                {list.map((z) => (
                                  <div
                                    key={z.id}
                                    className="p112-surface-variant rounded-xl px-3 py-2 text-[11px] space-y-0.5"
                                    style={{ borderLeft: `3px solid ${col}` }}
                                  >
                                    <p className="font-semibold p112-text break-words">
                                      {z.substanceName || z.activity || `${def.label}aandachtsgebied`}
                                    </p>
                                    {z.substanceName && z.activity && (
                                      <p className="p112-text-muted break-words">{z.activity}</p>
                                    )}
                                    {z.substanceCategory && (
                                      <p className="p112-text-muted">{z.substanceCategory}</p>
                                    )}
                                    {!z.substanceName && (
                                      <p className="text-[10px] p112-text-muted italic">
                                        Stofnaam niet openbaar in REV
                                      </p>
                                    )}
                                    {(z.distance || z.bleve !== null || z.fireType) && (
                                      <div className="flex flex-wrap gap-x-3 gap-y-0.5 pt-0.5 p112-text font-mono-data text-[10px]">
                                        {z.distance && <span>{z.distance} m</span>}
                                        {z.bleve !== null && <span>BLEVE: {z.bleve ? 'Ja' : 'Nee'}</span>}
                                        {z.fireType && <span>{z.fireType}</span>}
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
