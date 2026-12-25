import { isAllowedUpstreamUrl } from './auth.js';

const REV_WFS_BASE = 'https://rev-portaal.nl/geoserver/wfs';
const USER_AGENT = 'Pulse112Monitor/1.5 (+https://pulse-112-monitor.vercel.app)';

export interface RevSiteItem {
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
  polygon?: [number, number][]; // [lat, lon] pairs for footprint highlight
}

export interface RevZoneDetail {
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

type CacheEntry<T> = { data: T; expiresAt: number };
const revCache = new Map<string, CacheEntry<unknown>>();
const revInFlight = new Map<string, Promise<unknown>>();
const REV_TTL_MS = 10 * 60 * 1000;

async function fetchRevJson(url: string, timeoutMs = 8000): Promise<Record<string, unknown>> {
  if (!isAllowedUpstreamUrl(url)) {
    throw new Error('Niet-toegestane bron-URL');
  }
  const existing = revInFlight.get(url);
  if (existing) {
    return existing as Promise<Record<string, unknown>>;
  }

  const p = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
      });
      if (!res.ok) {
        throw new Error(`REV HTTP ${res.status}`);
      }
      const text = await res.text();
      if (!text.trim().startsWith('{')) {
        throw new Error('REV gaf geen geldige JSON-respons terug.');
      }
      return JSON.parse(text) as Record<string, unknown>;
    } finally {
      clearTimeout(timer);
      revInFlight.delete(url);
    }
  })();

  revInFlight.set(url, p);
  return p;
}

// Strict CQL sanitization (blocks quotes, semicolons, comments, wildcards, control chars)
export function sanitizeCqlSearch(raw: string): string {
  return raw
    .replace(/['";\\`%_*()=<>!|&]/g, '')
    .replace(/--+/g, '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

export function sanitizeSiteId(raw: string): string {
  const clean = raw.trim();
  // Official REV identificatie format: e.g. NL.IMEV.DCMR.5494604 or NL.IMEV.OMWB.RRGS_23610_1
  if (!/^[A-Za-z0-9._\-]{4,120}$/.test(clean)) return '';
  if (clean.includes('--') || clean.includes('..')) return '';
  return clean;
}

function isValidNlCoord(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= 50.5 &&
    lat <= 53.8 &&
    lon >= 3.1 &&
    lon <= 7.4
  );
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function cleanRevText(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') {
    if ('geenWaardeReden' in (val as Record<string, unknown>)) return '';
    return '';
  }
  const s = String(val).trim();
  if (!s) return '';
  if (s.includes('geenWaardeReden')) return '';
  if (s.toLowerCase() === 'null' || s.toLowerCase() === 'onbekend') return '';
  return s;
}

function classifySiteCategory(activities: string, labels: string, revCat: string): {
  group: RevSiteItem['categoryGroup'];
  label: string;
} {
  const hay = `${activities} ${labels} ${revCat}`.toLowerCase();
  if (hay.includes('seveso') || hay.includes('brzo')) {
    return { group: 'seveso', label: 'Seveso' };
  }
  if (
    hay.includes('opslag') ||
    hay.includes('tank') ||
    hay.includes('propaan') ||
    hay.includes('lpg') ||
    hay.includes('brandstof') ||
    hay.includes('vloeistof') ||
    hay.includes('gasfles') ||
    hay.includes('vuurwerk')
  ) {
    return { group: 'storage', label: 'Opslag/brandstoffen/gas' };
  }
  if (
    hay.includes('aardgas') ||
    hay.includes('mijnbouw') ||
    hay.includes('winning') ||
    hay.includes('gastransport') ||
    hay.includes('buisleiding') ||
    hay.includes('compressor')
  ) {
    return { group: 'gas', label: 'Aardgas/mijnbouw' };
  }
  return { group: 'other', label: 'Overig' };
}

function extractCenterAndPolygon(
  geometry: unknown,
  bbox: unknown
): { lat: number; lon: number; polygon?: [number, number][] } | null {
  // GeoJSON coordinates are [lon, lat] when srsName=EPSG:4326 is passed
  if (geometry && typeof geometry === 'object') {
    const geom = geometry as { type?: string; coordinates?: unknown };
    if (geom.type === 'Point' && Array.isArray(geom.coordinates) && geom.coordinates.length >= 2) {
      const lon = Number(geom.coordinates[0]);
      const lat = Number(geom.coordinates[1]);
      if (isValidNlCoord(lat, lon)) return { lat, lon };
    }
    const collectRing = (ring: unknown): [number, number][] => {
      if (!Array.isArray(ring)) return [];
      const pts: [number, number][] = [];
      for (const p of ring) {
        if (Array.isArray(p) && p.length >= 2) {
          const lon = Number(p[0]);
          const lat = Number(p[1]);
          if (isValidNlCoord(lat, lon)) pts.push([lat, lon]);
        }
      }
      return pts;
    };
    let ring: [number, number][] = [];
    if (geom.type === 'Polygon' && Array.isArray(geom.coordinates) && geom.coordinates.length > 0) {
      ring = collectRing(geom.coordinates[0]);
    } else if (
      geom.type === 'MultiPolygon' &&
      Array.isArray(geom.coordinates) &&
      Array.isArray(geom.coordinates[0]) &&
      (geom.coordinates[0] as unknown[]).length > 0
    ) {
      ring = collectRing((geom.coordinates[0] as unknown[])[0]);
    }
    if (ring.length > 0) {
      let sumLat = 0;
      let sumLon = 0;
      for (const [la, lo] of ring) {
        sumLat += la;
        sumLon += lo;
      }
      return {
        lat: sumLat / ring.length,
        lon: sumLon / ring.length,
        polygon: ring.slice(0, 80),
      };
    }
  }
  if (Array.isArray(bbox) && bbox.length >= 4) {
    const minLon = Number(bbox[0]);
    const minLat = Number(bbox[1]);
    const maxLon = Number(bbox[2]);
    const maxLat = Number(bbox[3]);
    const lat = (minLat + maxLat) / 2;
    const lon = (minLon + maxLon) / 2;
    if (isValidNlCoord(lat, lon)) return { lat, lon };
  }
  return null;
}

function mapFeatureToSite(feature: Record<string, unknown>, refLat?: number, refLon?: number): RevSiteItem | null {
  const props = (feature.properties || {}) as Record<string, unknown>;
  const center = extractCenterAndPolygon(feature.geometry, feature.bbox);
  if (!center) return null;

  const siteId = cleanRevText(props.identificatie);
  const name =
    cleanRevText(props.bedrijfsnaam) ||
    cleanRevText(props.naam_exploitant) ||
    cleanRevText(props.locatieomschrijving);
  if (!name) return null;

  const activities = cleanRevText(props.evactiviteiten);
  const labels = cleanRevText(props.labels);
  const revCategory = cleanRevText(props.rev_categorie);
  const cat = classifySiteCategory(activities, labels, revCategory);

  const item: RevSiteItem = {
    id: String(feature.id || siteId || `${center.lat.toFixed(5)}-${center.lon.toFixed(5)}`),
    siteId: siteId || String(feature.id || ''),
    name,
    operator: cleanRevText(props.naam_exploitant),
    activities,
    labels,
    revCategory,
    categoryGroup: cat.group,
    categoryLabel: cat.label,
    description: cleanRevText(props.locatieomschrijving),
    lat: Number(center.lat.toFixed(6)),
    lon: Number(center.lon.toFixed(6)),
    ...(center.polygon && center.polygon.length >= 3 ? { polygon: center.polygon } : {}),
  };

  if (typeof refLat === 'number' && typeof refLon === 'number' && isValidNlCoord(refLat, refLon)) {
    item.distanceMeters = Math.round(haversineMeters(refLat, refLon, center.lat, center.lon));
  }
  return item;
}

function parseSubstance(raw: unknown): {
  name: string | null;
  category: string | null;
  unknown: boolean;
} {
  if (raw === null || raw === undefined) {
    return { name: null, category: null, unknown: true };
  }
  let obj: Record<string, unknown> | null = null;
  if (typeof raw === 'object') {
    obj = raw as Record<string, unknown>;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return { name: null, category: null, unknown: true };
    if (trimmed.startsWith('{')) {
      try {
        obj = JSON.parse(trimmed) as Record<string, unknown>;
      } catch {
        return { name: trimmed.includes('geenWaardeReden') ? null : trimmed, category: null, unknown: trimmed.includes('geenWaardeReden') };
      }
    } else {
      return { name: trimmed, category: null, unknown: false };
    }
  }
  if (!obj || 'geenWaardeReden' in obj) {
    return { name: null, category: null, unknown: true };
  }
  const chem = cleanRevText(obj.chemischeNaam);
  const naam = cleanRevText(obj.naam);
  const cat = cleanRevText(obj.categorieNaam);
  const name = chem || naam || null;
  const category = cat || null;
  return { name, category, unknown: !name && !category };
}

export async function fetchRevSites(params: {
  minLat?: number;
  minLon?: number;
  maxLat?: number;
  maxLon?: number;
  q?: string;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const propList =
    'geometrie,identificatie,bedrijfsnaam,naam_exploitant,evactiviteiten,labels,rev_categorie,locatieomschrijving';

  const qRaw = (params.q || '').trim();
  const hasSearch = qRaw.length > 0;

  const qs = new URLSearchParams({
    service: 'WFS',
    version: '2.0.0',
    request: 'GetFeature',
    typeNames: 'rev_public:ev_locatie_activiteiten',
    outputFormat: 'application/json',
    srsName: 'EPSG:4326',
    propertyName: propList,
    count: hasSearch ? '40' : '150',
  });

  let cacheKey: string;
  if (hasSearch) {
    const safeQ = sanitizeCqlSearch(qRaw);
    if (safeQ.length < 2) {
      return { status: 400, body: { error: 'Zoekterm moet minimaal 2 geldige tekens bevatten.' } };
    }
    const upper = safeQ.toUpperCase();
    // Safe CQL filter using stripped alphanumeric search text
    qs.set(
      'cql_filter',
      `strToUpperCase(bedrijfsnaam) LIKE '%${upper}%' OR strToUpperCase(naam_exploitant) LIKE '%${upper}%'`
    );
    cacheKey = `search:${upper}`;
  } else {
    const { minLat, minLon, maxLat, maxLon } = params;
    if (
      typeof minLat !== 'number' ||
      typeof minLon !== 'number' ||
      typeof maxLat !== 'number' ||
      typeof maxLon !== 'number' ||
      !isValidNlCoord(minLat, minLon) ||
      !isValidNlCoord(maxLat, maxLon) ||
      minLat >= maxLat ||
      minLon >= maxLon
    ) {
      return { status: 400, body: { error: 'Ongeldige kaartcoördinaten (bbox).' } };
    }
    // Cap bbox span so a client cannot request the entire country at once via WFS
    if (maxLat - minLat > 0.8 || maxLon - minLon > 1.2) {
      return { status: 400, body: { error: 'Zoom verder in om bedrijfslocaties te laden.' } };
    }
    // REV WFS 2.0.0 EPSG:4326 axis order is lat,lon,lat,lon
    qs.set(
      'bbox',
      `${minLat.toFixed(5)},${minLon.toFixed(5)},${maxLat.toFixed(5)},${maxLon.toFixed(5)},urn:ogc:def:crs:EPSG::4326`
    );
    cacheKey = `bbox:${minLat.toFixed(3)},${minLon.toFixed(3)},${maxLat.toFixed(3)},${maxLon.toFixed(3)}`;
  }

  const cached = revCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { status: 200, body: cached.data as Record<string, unknown> };
  }

  try {
    const json = await fetchRevJson(`${REV_WFS_BASE}?${qs.toString()}`, 8500);
    const features = Array.isArray(json.features) ? (json.features as Record<string, unknown>[]) : [];
    const seen = new Set<string>();
    const sites: RevSiteItem[] = [];
    for (const f of features) {
      const mapped = mapFeatureToSite(f);
      if (!mapped) continue;
      const dedupKey = mapped.siteId || `${mapped.name}|${mapped.lat.toFixed(4)}|${mapped.lon.toFixed(4)}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      sites.push(mapped);
    }
    const payload = {
      source: 'Register Externe Veiligheidsrisico’s (REV)',
      fetchedAt: Date.now(),
      sites,
    };
    if (revCache.size > 300) revCache.clear();
    revCache.set(cacheKey, { data: payload, expiresAt: Date.now() + REV_TTL_MS });
    return { status: 200, body: payload };
  } catch {
    return { status: 502, body: { error: 'REV-gegevens tijdelijk niet bereikbaar.', sites: [] } };
  }
}

export async function fetchRevZones(siteIdRaw: string): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  const siteId = sanitizeSiteId(siteIdRaw);
  if (!siteId) {
    return { status: 400, body: { error: 'Ongeldige REV-locatie-ID.' } };
  }

  const cacheKey = `zones:${siteId}`;
  const cached = revCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { status: 200, body: cached.data as Record<string, unknown> };
  }

  // Exact official REV schema properties (explicitly skipping afstand_of_geometrie & geometrie for speed)
  const layers: Array<{
    type: RevZoneDetail['zoneType'];
    label: string;
    layer: string;
    props: string;
  }> = [
    {
      type: 'gifwolk',
      label: 'Gifwolk',
      layer: 'rev_public:ev_gifwolkaandachtsgebieden',
      props: 'identificatie,hoortbij,evactiviteit,aard_risico,maatgevende_stof,afstand,rev_categorie',
    },
    {
      type: 'explosie',
      label: 'Explosie',
      layer: 'rev_public:ev_explosieaandachtsgebieden',
      props: 'identificatie,hoortbij,evactiviteit,aard_risico,maatgevende_stof,bleve,afstand,rev_categorie',
    },
    {
      type: 'brand',
      label: 'Brand',
      layer: 'rev_public:ev_brandaandachtsgebieden',
      props: 'identificatie,hoortbij,evactiviteit,aard_risico,maatgevende_stof,type_brand,afstand,rev_categorie',
    },
  ];

  const results = await Promise.allSettled(
    layers.map(async (layer) => {
      const qs = new URLSearchParams({
        service: 'WFS',
        version: '2.0.0',
        request: 'GetFeature',
        typeNames: layer.layer,
        outputFormat: 'application/json',
        propertyName: layer.props,
        count: '25',
        cql_filter: `hoortbij LIKE '${siteId}%'`,
      });
      const json = await fetchRevJson(`${REV_WFS_BASE}?${qs.toString()}`, 7500);
      const features = Array.isArray(json.features) ? (json.features as Record<string, unknown>[]) : [];
      return features.map((f): RevZoneDetail => {
        const p = (f.properties || {}) as Record<string, unknown>;
        const stof = parseSubstance(p.maatgevende_stof);
        const bleveVal =
          typeof p.bleve === 'boolean'
            ? p.bleve
            : typeof p.bleve === 'string' && (p.bleve === 'true' || p.bleve === 'false')
              ? p.bleve === 'true'
              : null;
        return {
          id: String(f.id || cleanRevText(p.identificatie) || Math.random()),
          zoneType: layer.type,
          zoneLabel: layer.label,
          hoortbij: cleanRevText(p.hoortbij),
          activity: cleanRevText(p.evactiviteit),
          substanceName: stof.name,
          substanceCategory: stof.category,
          substanceUnknown: stof.unknown,
          bleve: bleveVal,
          fireType: cleanRevText(p.type_brand) || null,
          distance: cleanRevText(p.afstand) || null,
          riskNature: cleanRevText(p.aard_risico) || null,
          revCategory: cleanRevText(p.rev_categorie) || null,
        };
      });
    })
  );

  const zones: RevZoneDetail[] = [];
  for (const r of results) {
    if (r.status === 'fulfilled') {
      zones.push(...r.value);
    }
  }

  const payload = {
    source: 'Register Externe Veiligheidsrisico’s (REV)',
    siteId,
    fetchedAt: Date.now(),
    zones,
  };
  if (revCache.size > 300) revCache.clear();
  revCache.set(cacheKey, { data: payload, expiresAt: Date.now() + REV_TTL_MS });
  return { status: 200, body: payload };
}

export async function fetchRevNearby(
  lat: number,
  lon: number,
  radiusM = 850
): Promise<{ status: number; body: Record<string, unknown> }> {
  if (!isValidNlCoord(lat, lon)) {
    return { status: 400, body: { error: 'Ongeldige coördinaten.' } };
  }
  const safeRadius = Math.max(100, Math.min(2500, Math.round(radiusM || 850)));
  const cacheKey = `nearby:${lat.toFixed(3)},${lon.toFixed(3)},${safeRadius}`;
  const cached = revCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { status: 200, body: cached.data as Record<string, unknown> };
  }

  // Convert radius to safe degree pad (with small margin for polygon centers)
  const dLat = (safeRadius + 250) / 111320;
  const dLon = (safeRadius + 250) / (111320 * Math.cos((lat * Math.PI) / 180));
  const minLat = Math.max(50.5, lat - dLat);
  const maxLat = Math.min(53.8, lat + dLat);
  const minLon = Math.max(3.1, lon - dLon);
  const maxLon = Math.min(7.4, lon + dLon);

  const qs = new URLSearchParams({
    service: 'WFS',
    version: '2.0.0',
    request: 'GetFeature',
    typeNames: 'rev_public:ev_locatie_activiteiten',
    outputFormat: 'application/json',
    srsName: 'EPSG:4326',
    propertyName:
      'geometrie,identificatie,bedrijfsnaam,naam_exploitant,evactiviteiten,labels,rev_categorie,locatieomschrijving',
    count: '30',
    bbox: `${minLat.toFixed(5)},${minLon.toFixed(5)},${maxLat.toFixed(5)},${maxLon.toFixed(5)},urn:ogc:def:crs:EPSG::4326`,
  });

  try {
    const json = await fetchRevJson(`${REV_WFS_BASE}?${qs.toString()}`, 6500);
    const features = Array.isArray(json.features) ? (json.features as Record<string, unknown>[]) : [];
    const seen = new Set<string>();
    const matches: RevSiteItem[] = [];
    for (const f of features) {
      const mapped = mapFeatureToSite(f, lat, lon);
      if (!mapped) continue;
      if ((mapped.distanceMeters ?? Infinity) > safeRadius) continue;
      const dedupKey = mapped.siteId || mapped.name.toLowerCase();
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      matches.push(mapped);
    }
    matches.sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0));
    const payload = {
      source: 'Register Externe Veiligheidsrisico’s (REV)',
      fetchedAt: Date.now(),
      radiusMeters: safeRadius,
      nearest: matches[0] || null,
      sites: matches.slice(0, 5),
    };
    if (revCache.size > 300) revCache.clear();
    revCache.set(cacheKey, { data: payload, expiresAt: Date.now() + REV_TTL_MS });
    return { status: 200, body: payload };
  } catch {
    return {
      status: 200,
      body: { source: 'Register Externe Veiligheidsrisico’s (REV)', fetchedAt: Date.now(), nearest: null, sites: [] },
    };
  }
}
