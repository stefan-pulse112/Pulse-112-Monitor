import { XMLParser } from 'fast-xml-parser';
import crypto from 'crypto';

// Minimal cross-runtime HTTP interfaces compatible with Vercel Node Serverless Functions
// without adding extra @vercel/node dependencies.
export interface ApiRequest {
  method?: string;
  url?: string;
  query?: Record<string, string | string[] | undefined>;
}

export interface ApiResponse {
  statusCode: number;
  setHeader(name: string, value: string): unknown;
  end(chunk?: string): unknown;
  status?: (code: number) => ApiResponse;
  json?: (body: unknown) => unknown;
}

export function getQueryParam(req: ApiRequest, key: string): string {
  const fromObj = req.query?.[key];
  if (typeof fromObj === 'string') return fromObj;
  if (Array.isArray(fromObj) && typeof fromObj[0] === 'string') return fromObj[0];
  if (req.url) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      return parsed.searchParams.get(key) ?? '';
    } catch {
      return '';
    }
  }
  return '';
}

export function sendJson(
  res: ApiResponse,
  statusCode: number,
  body: unknown,
  cacheControl?: string
): void {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (cacheControl) {
    res.setHeader('Cache-Control', cacheControl);
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    const nextRes = res.status(statusCode);
    if (typeof nextRes.json === 'function') {
      nextRes.json(body);
      return;
    }
  }
  res.statusCode = statusCode;
  res.end(JSON.stringify(body));
}

export function handleMethodNotAllowed(req: ApiRequest, res: ApiResponse): boolean {
  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    sendJson(res, 405, { error: 'Alleen GET-verzoeken zijn toegestaan.' });
    return true;
  }
  return false;
}

// Strict allowlist of Dutch P2000 RSS feeds (prevents SSRF)
export const ALLOWED_FEEDS: Record<
  string,
  { url: string; sourceName: string; defaultDiscipline?: string }
> = {
  all: { url: 'https://alarmeringen.nl/feeds/all.rss', sourceName: 'Alarmeringen.nl' },
  sirenes: { url: 'https://sirenes.app/rss.xml', sourceName: 'Sirenes.app' },
  brandweer: {
    url: 'https://alarmeringen.nl/feeds/discipline/brandweer.rss',
    sourceName: 'Alarmeringen.nl',
    defaultDiscipline: 'BRANDWEER',
  },
  ambulance: {
    url: 'https://alarmeringen.nl/feeds/discipline/ambulance.rss',
    sourceName: 'Alarmeringen.nl',
    defaultDiscipline: 'AMBULANCE',
  },
  politie: {
    url: 'https://alarmeringen.nl/feeds/discipline/politie.rss',
    sourceName: 'Alarmeringen.nl',
    defaultDiscipline: 'POLITIE',
  },
  knrm: {
    url: 'https://alarmeringen.nl/feeds/discipline/knrm.rss',
    sourceName: 'Alarmeringen.nl',
    defaultDiscipline: 'KNRM',
  },
};

type CacheEntry<T> = { data: T; expiresAt: number };
const rssCache = new Map<string, CacheEntry<unknown>>();
const geoCache = new Map<string, CacheEntry<unknown>>();
const stationCache = new Map<string, CacheEntry<unknown>>();
const routeCache = new Map<string, CacheEntry<unknown>>();

const RSS_TTL_MS = 18_000;
const GEO_TTL_MS = 24 * 60 * 60 * 1000;
const STATION_TTL_MS = 60 * 60 * 1000;
const ROUTE_TTL_MS = 10 * 60 * 1000;

const USER_AGENT = 'Pulse112Monitor/1.0 (+https://pulse112.nl; p2000-pwa)';

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
  parseTagValue: false,
});

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function stripHtml(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<br\s*\/?>/gi, ' · ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function detectDiscipline(text: string, fallback?: string): string {
  const lower = text.toLowerCase();
  if (/(traumaheli|lifeliner|mmt|mobiel medisch|heli)/.test(lower)) return 'TRAUMAHELI';
  if (/(knrm|kustwacht|reddingboot|reddingsbrigade)/.test(lower)) return 'KNRM';
  if (
    /(^|\s)(br|brandweer|ts\s?\d|hw\s?\d|rv\s?\d|al\s?\d|hv\s?\d|ovd-b|b-?\d{1,2}\s|p\s?\d\s+b[a-z]{2}-)/i.test(
      text
    ) ||
    /brand|buitenbrand|gebouwbrand|woningbrand|nacontrole|stormschade|reanimatie.*brand|b-\d/.test(
      lower
    )
  ) {
    if (
      /(ambu|ambulance|\ba1\b|\ba2\b|\bb1\b|\bb2\b|vws)/.test(lower) &&
      !/(brandweer|woningbrand|buitenbrand|autobrand|ts\s?\d|ovd-b)/.test(lower)
    ) {
      return 'AMBULANCE';
    }
    return 'BRANDWEER';
  }
  if (/(^|\s)(a1|a2|b1|b2)(\s|:|$)|ambulance|ambu\b|vws\b|meldkamer ambulance/.test(lower)) {
    return 'AMBULANCE';
  }
  if (
    /(politie|aanrijding|ongeval|steekpartij|overval|inbraak|vechtpartij|verdachte|vermissing|ovd-p|noodhulp|burgeronderzoek)/.test(
      lower
    )
  ) {
    return 'POLITIE';
  }
  return fallback || 'OVERIG';
}

function detectPriority(text: string, discipline: string): { priority: number; priorityCode: string } {
  const t = text.trim();
  if (/\bP\s?1\b|\bPRIO\s?1\b|\bA1\b/i.test(t) || discipline === 'TRAUMAHELI') {
    const code = /\bA1\b/i.test(t) ? 'A1' : 'PRIO 1';
    return { priority: 1, priorityCode: code };
  }
  if (/\bP\s?2\b|\bPRIO\s?2\b|\bA2\b/i.test(t)) {
    const code = /\bA2\b/i.test(t) ? 'A2' : 'PRIO 2';
    return { priority: 2, priorityCode: code };
  }
  if (/\bP\s?3\b|\bPRIO\s?3\b|\bB1\b|\bB2\b/i.test(t)) {
    const match = t.match(/\b(B1|B2|P\s?3|PRIO\s?3)\b/i);
    return {
      priority: 3,
      priorityCode: match ? match[1].toUpperCase().replace(/^P(\d)$/, 'PRIO $1') : 'PRIO 3',
    };
  }
  return { priority: 0, priorityCode: 'INFO' };
}

function extractCapcodes(text: string): string[] {
  const matches = text.match(/\b\d{7}\b/g) || [];
  return Array.from(new Set(matches));
}

function extractCallSigns(text: string): string[] {
  const patterns = [
    /\b\d{2}-\d{4}\b/g,
    /\b\d{2}-\d{3}\b/g,
    /\b(?:TS|HV|AL|RV|HW|OVD-B|OVD-P|OVD-G|MMT|LFL|KST|RB)[\s-]?\d{1,4}\b/gi,
    /\b(?:Lifeliner|LIFELINER)\s?\d\b/gi,
    /\b(?:Ambu|AMBU)\s?\d{2}-?\d{3}\b/gi,
  ];
  const found: string[] = [];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      for (const item of m) {
        const clean = item.trim().toUpperCase();
        if (!found.includes(clean)) found.push(clean);
      }
    }
  }
  return found.slice(0, 8);
}

const KNOWN_REGIONS: Array<{ keywords: string[]; region: string; province: string }> = [
  { keywords: ['groningen', 'delfzijl', 'veendam', 'hoogezand', 'winschoten', 'appeldam'], region: 'Groningen', province: 'Groningen' },
  { keywords: ['leeuwarden', 'sneek', 'heerenveen', 'drachten', 'harlingen', 'dokkum', 'ameland', 'terschelling'], region: 'Fryslân', province: 'Friesland' },
  { keywords: ['assen', 'emmen', 'hoogeveen', 'meppel', 'coevorden'], region: 'Drenthe', province: 'Drenthe' },
  { keywords: ['zwolle', 'deventer', 'kampen', 'hardenberg', 'steenwijk', 'raalte'], region: 'IJsselland', province: 'Overijssel' },
  { keywords: ['enschede', 'hengelo', 'almelo', 'oldenzaal', 'rijssen', 'haaksbergen'], region: 'Twente', province: 'Overijssel' },
  { keywords: ['apeldoorn', 'zutphen', 'harderwijk', 'ede', 'barneveld', 'wageningen', 'nunspeet'], region: 'Noord- en Oost-Gelderland', province: 'Gelderland' },
  { keywords: ['arnhem', 'doetinchem', 'zevenaar', 'winterswijk', 'rheden', 'duiven'], region: 'Gelderland-Midden', province: 'Gelderland' },
  { keywords: ['nijmegen', 'tiel', 'wijchen', 'culemborg', 'zaltbommel', 'bemmel', 'beuningen'], region: 'Gelderland-Zuid', province: 'Gelderland' },
  { keywords: ['almere', 'lelystad', 'dronten', 'emmeloord', 'zeewolde', 'urk'], region: 'Flevoland', province: 'Flevoland' },
  { keywords: ['utrecht', 'amersfoort', 'nieuwegein', 'veenendaal', 'zeist', 'woerden', 'houten', 'ijsselstein', 'soest'], region: 'Utrecht', province: 'Utrecht' },
  { keywords: ['alkmaar', 'den helder', 'hoorn', 'heerhugowaard', 'texel', 'schagen', 'enkhuizen'], region: 'Noord-Holland Noord', province: 'Noord-Holland' },
  { keywords: ['haarlem', 'velsen', 'ijmuiden', 'beverwijk', 'heemskerk', 'zandvoort', 'hoofddorp', 'schiphol', 'haarlemmermeer'], region: 'Kennemerland', province: 'Noord-Holland' },
  { keywords: ['amsterdam', 'amstelveen', 'diemen', 'uithoorn', 'aalsmeer', 'ouderkerk'], region: 'Amsterdam-Amstelland', province: 'Noord-Holland' },
  { keywords: ['zaandam', 'purmerend', 'zaanstad', 'volendam', 'edam', 'wormerveer', 'waterland'], region: 'Zaanstreek-Waterland', province: 'Noord-Holland' },
  { keywords: ['hilversum', 'bussum', 'huizen', 'naarden', 'weesp', 'laren', 'blaricum'], region: 'Gooi en Vechtstreek', province: 'Noord-Holland' },
  { keywords: ['den haag', 's-gravenhage', 'zoetermeer', 'delft', 'rijswijk', 'leidschendam', 'voorburg', 'scheveningen', 'westland', 'naaldwijk'], region: 'Haaglanden', province: 'Zuid-Holland' },
  { keywords: ['leiden', 'gouda', 'alphen aan den rijn', 'katwijk', 'noordwijk', 'wassenaar', 'bodegraven', 'waddinxveen'], region: 'Hollands Midden', province: 'Zuid-Holland' },
  { keywords: ['rotterdam', 'schiedam', 'vlaardingen', 'spijkenisse', 'capelle aan den ijssel', 'barendrecht', 'ridderkerk', 'hoek van holland', 'maassluis', 'hellevoetsluis', 'brielle'], region: 'Rotterdam-Rijnmond', province: 'Zuid-Holland' },
  { keywords: ['dordrecht', 'gorinchem', 'zwijndrecht', 'papendrecht', 'sliedrecht', 'hendrik-ido-ambacht'], region: 'Zuid-Holland Zuid', province: 'Zuid-Holland' },
  { keywords: ['middelburg', 'vlissingen', 'goes', 'terneuzen', 'breskens', 'zierikzee', 'domburg', 'renesse'], region: 'Zeeland', province: 'Zeeland' },
  { keywords: ['breda', 'roosendaal', 'bergen op zoom', 'oosterhout', 'etten-leur', 'moerdijk'], region: 'Midden- en West-Brabant', province: 'Noord-Brabant' },
  { keywords: ['tilburg', 's-hertogenbosch', 'den bosch', 'oss', 'waalwijk', 'uden', 'veghel', 'boxtel', 'vught'], region: 'Brabant-Noord', province: 'Noord-Brabant' },
  { keywords: ['eindhoven', 'helmond', 'veldhoven', 'valkenswaard', 'geldrop', 'best', 'nuenen', 'deurne'], region: 'Brabant-Zuidoost', province: 'Noord-Brabant' },
  { keywords: ['venlo', 'roermond', 'weert', 'venray', 'tegelen', 'horst'], region: 'Limburg-Noord', province: 'Limburg' },
  { keywords: ['maastricht', 'heerlen', 'sittard', 'geleen', 'kerkrade', 'valkenburg', 'landgraaf', 'brunssum'], region: 'Zuid-Limburg', province: 'Limburg' },
];

function inferRegionProvince(text: string): { region: string; province: string } {
  const lower = text.toLowerCase();
  for (const entry of KNOWN_REGIONS) {
    if (entry.keywords.some((k) => lower.includes(k))) {
      return { region: entry.region, province: entry.province };
    }
  }
  return { region: 'Nederland', province: 'Onbekend' };
}

function parseStreetAndCity(
  title: string,
  desc: string
): { street: string; city: string; road: string; readableSummary: string } {
  const combined = `${title} ${desc}`;
  const roadMatch = combined.match(/\b([AN]\d{1,3}(?:\s?(?:Re|Li)\s?\d+[,.]?\d*)?)\b/);
  const road = roadMatch ? roadMatch[1].trim() : '';

  let street = '';
  let city = '';

  const inMatch = title.match(/\b(?:in|te)\s+([A-ZÀ-ÿ][A-Za-zÀ-ÿ'’\-\s]{1,28})$/);
  if (inMatch) {
    city = inMatch[1].trim().replace(/[.,]+$/, '');
  }

  const addrMatch = desc.match(
    /([A-ZÀ-ÿ][a-zà-ÿA-ZÀ-ÿ'’\-]+(?:straat|laan|weg|plein|gracht|singel|dijk|kade|pad|steeg|ring|dreef|markt|baan|hof|oord|park|berg|bos)(?:\s+\d+[a-zA-Z]?)?)/
  );
  if (addrMatch) {
    street = addrMatch[1].trim();
  }

  if (!street && !city) {
    const parts = title.split(/\s[-–—:]\s/).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      const candidateCity = parts[parts.length - 1].replace(/\d{7}/g, '').trim();
      if (candidateCity.length >= 2 && candidateCity.length <= 28 && /^[A-ZÀ-ÿ]/.test(candidateCity)) {
        city = candidateCity;
      }
      if (parts.length >= 3) {
        street = parts[parts.length - 2].replace(/\d{7}/g, '').trim();
      }
    }
  }

  if (!city) {
    const lower = combined.toLowerCase();
    for (const entry of KNOWN_REGIONS) {
      const hit = entry.keywords.find((k) => new RegExp(`\\b${k}\\b`, 'i').test(lower));
      if (hit) {
        city = hit.charAt(0).toUpperCase() + hit.slice(1);
        break;
      }
    }
  }

  const readableSummary = title
    .replace(/\b\d{7}\b/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return { street, city, road, readableSummary };
}

function parseCoord(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const n = Number(value.trim());
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

export function isValidNlCoord(lat?: number, lon?: number): boolean {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= 50.5 &&
    lat <= 53.8 &&
    lon >= 3.1 &&
    lon <= 7.4
  );
}

export interface ParsedIncident {
  incidentId: string;
  title: string;
  readableSummary: string;
  rawMessage: string;
  discipline: string;
  priority: number;
  priorityCode: string;
  street: string;
  city: string;
  region: string;
  province: string;
  road: string;
  timeDisplay: string;
  incidentTimestampMillis: number;
  latitude?: number;
  longitude?: number;
  exactLocation: boolean;
  capcodes: string[];
  callSigns: string[];
  sourceName: string;
  sourceUrl: string;
}

function parseRssXml(xmlText: string, sourceName: string, defaultDiscipline?: string): ParsedIncident[] {
  const parsed = xmlParser.parse(xmlText);
  const channel = parsed?.rss?.channel || parsed?.feed;
  if (!channel) return [];
  const rawItems = channel.item || channel.entry || [];
  const items: Record<string, unknown>[] = Array.isArray(rawItems) ? rawItems : [rawItems];

  const out: ParsedIncident[] = [];
  for (const item of items.slice(0, 80)) {
    const rawTitle = stripHtml(String(item.title ?? ''));
    const rawDesc = stripHtml(String(item.description ?? item.summary ?? item.content ?? ''));
    if (!rawTitle && !rawDesc) continue;

    const fullText = `${rawTitle} ${rawDesc}`;
    const discipline = detectDiscipline(fullText, defaultDiscipline);
    const { priority, priorityCode } = detectPriority(fullText, discipline);
    const capcodes = extractCapcodes(fullText);
    const callSigns = extractCallSigns(fullText);
    const { street, city, road, readableSummary } = parseStreetAndCity(rawTitle, rawDesc);
    const { region, province } = inferRegionProvince(`${rawTitle} ${rawDesc} ${city}`);

    const pubDateStr = String(item.pubDate ?? item.updated ?? item.published ?? '');
    const parsedTime = pubDateStr ? Date.parse(pubDateStr) : NaN;
    const timestamp = Number.isFinite(parsedTime) ? parsedTime : Date.now();
    const d = new Date(timestamp);
    const timeDisplay = d.toLocaleTimeString('nl-NL', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZone: 'Europe/Amsterdam',
    });

    let lat = parseCoord(item['geo:lat']);
    let lon = parseCoord(item['geo:long']);
    if ((lat === undefined || lon === undefined) && typeof item['georss:point'] === 'string') {
      const [la, lo] = item['georss:point'].trim().split(/\s+/);
      lat = parseCoord(la);
      lon = parseCoord(lo);
    }
    const exactLocation = isValidNlCoord(lat, lon);

    const linkObj = item.link as string | { '@_href'?: string } | undefined;
    const rawLink = typeof linkObj === 'string' ? linkObj : linkObj?.['@_href'] ?? '';
    const safeUrl = /^https?:\/\//i.test(rawLink) ? rawLink : '';
    const guid =
      typeof item.guid === 'string'
        ? item.guid
        : item.guid && typeof item.guid === 'object'
          ? String((item.guid as Record<string, unknown>)['#text'] ?? '')
          : '';
    const idSeed = `${guid || safeUrl || rawTitle}|${timestamp}`;
    const incidentId = sha256Hex(idSeed);

    out.push({
      incidentId,
      title: rawTitle || readableSummary.slice(0, 90),
      readableSummary: readableSummary || rawTitle,
      rawMessage: rawDesc || rawTitle,
      discipline,
      priority,
      priorityCode,
      street,
      city,
      region,
      province,
      road,
      timeDisplay,
      incidentTimestampMillis: timestamp,
      ...(exactLocation ? { latitude: lat, longitude: lon } : {}),
      exactLocation,
      capcodes,
      callSigns,
      sourceName,
      sourceUrl: safeUrl,
    });
  }
  return out;
}

// Keep upstream fetch timeout <= 7s so Vercel Hobby 10s limit returns cleanly
async function fetchWithTimeout(url: string, timeoutMs = 7000): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/rss+xml, application/xml, text/xml, application/json;q=0.9, */*;q=0.5',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchRssSingle(sourceKeyRaw: string): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  const sourceKey = (sourceKeyRaw || 'all').toLowerCase();
  const feed = ALLOWED_FEEDS[sourceKey];
  if (!feed) {
    return { status: 400, body: { error: 'Ongeldige RSS-bron.' } };
  }

  const cached = rssCache.get(sourceKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { status: 200, body: cached.data as Record<string, unknown> };
  }

  try {
    const response = await fetchWithTimeout(feed.url, 7000);
    if (!response.ok) {
      throw new Error(`Feed returned ${response.status}`);
    }
    const xml = await response.text();
    const items = parseRssXml(xml, feed.sourceName, feed.defaultDiscipline);
    const payload = {
      source: sourceKey,
      sourceName: feed.sourceName,
      fetchedAt: Date.now(),
      items,
    };
    rssCache.set(sourceKey, { data: payload, expiresAt: Date.now() + RSS_TTL_MS });
    return { status: 200, body: payload };
  } catch (err) {
    if (cached) {
      return { status: 200, body: { ...(cached.data as Record<string, unknown>), stale: true } };
    }
    return {
      status: 502,
      body: {
        error: `Feed (${feed.sourceName}) tijdelijk niet bereikbaar.`,
        source: sourceKey,
        detail: err instanceof Error ? err.message : 'Onbekende fout',
        items: [],
      },
    };
  }
}

export async function fetchRssCombined(): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  const cached = rssCache.get('__combined__');
  if (cached && cached.expiresAt > Date.now()) {
    return { status: 200, body: cached.data as Record<string, unknown> };
  }

  const sources = ['all', 'sirenes'] as const;
  const results = await Promise.allSettled(
    sources.map(async (key) => {
      const feed = ALLOWED_FEEDS[key];
      const response = await fetchWithTimeout(feed.url, 7000);
      if (!response.ok) throw new Error(`${feed.sourceName}: HTTP ${response.status}`);
      const xml = await response.text();
      return {
        key,
        sourceName: feed.sourceName,
        items: parseRssXml(xml, feed.sourceName, feed.defaultDiscipline),
      };
    })
  );

  const merged: ParsedIncident[] = [];
  const seen = new Set<string>();
  const activeSources: string[] = [];
  const errors: string[] = [];

  for (const r of results) {
    if (r.status === 'fulfilled') {
      activeSources.push(r.value.sourceName);
      for (const item of r.value.items) {
        const dedupKey = `${item.discipline}|${item.city.toLowerCase()}|${item.readableSummary.toLowerCase().slice(0, 48)}|${Math.floor(item.incidentTimestampMillis / 120_000)}`;
        if (!seen.has(dedupKey)) {
          seen.add(dedupKey);
          merged.push(item);
        }
      }
    } else {
      errors.push(r.reason instanceof Error ? r.reason.message : 'Bron onbereikbaar');
    }
  }

  merged.sort((a, b) => b.incidentTimestampMillis - a.incidentTimestampMillis);
  const payload = {
    fetchedAt: Date.now(),
    activeSources,
    errors,
    items: merged.slice(0, 120),
  };
  if (merged.length > 0) {
    rssCache.set('__combined__', { data: payload, expiresAt: Date.now() + RSS_TTL_MS });
  }
  return { status: 200, body: payload };
}

export async function fetchGeocode(queryRaw: string): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  const q = queryRaw.trim().slice(0, 160);
  if (!q || q.length < 2) {
    return { status: 400, body: { error: 'Zoekterm ontbreekt.' } };
  }

  const cacheKey = q.toLowerCase();
  const cached = geoCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { status: 200, body: cached.data as Record<string, unknown> };
  }

  const nominatimUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=nl&limit=1&q=${encodeURIComponent(q)}`;
  try {
    const r = await fetchWithTimeout(nominatimUrl, 5500);
    if (r.ok) {
      const arr = (await r.json()) as Array<{ lat: string; lon: string; display_name: string }>;
      if (arr.length > 0) {
        const lat = Number(arr[0].lat);
        const lon = Number(arr[0].lon);
        if (isValidNlCoord(lat, lon)) {
          const payload = { lat, lon, displayName: arr[0].display_name, provider: 'Nominatim' };
          geoCache.set(cacheKey, { data: payload, expiresAt: Date.now() + GEO_TTL_MS });
          return { status: 200, body: payload };
        }
      }
    }
  } catch {
    // Fallback to Photon
  }

  try {
    const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(q + ' Nederland')}&limit=1&lang=en`;
    const r = await fetchWithTimeout(photonUrl, 5500);
    if (r.ok) {
      const json = (await r.json()) as {
        features?: Array<{
          geometry?: { coordinates?: [number, number] };
          properties?: { name?: string; city?: string };
        }>;
      };
      const feat = json.features?.[0];
      const coords = feat?.geometry?.coordinates;
      if (coords && isValidNlCoord(coords[1], coords[0])) {
        const payload = {
          lat: coords[1],
          lon: coords[0],
          displayName: [feat?.properties?.name, feat?.properties?.city].filter(Boolean).join(', ') || q,
          provider: 'Photon',
        };
        geoCache.set(cacheKey, { data: payload, expiresAt: Date.now() + GEO_TTL_MS });
        return { status: 200, body: payload };
      }
    }
  } catch {
    // Handled below
  }

  return { status: 404, body: { error: 'Geen locatie gevonden in Nederland.' } };
}

export async function fetchStations(
  lat: number,
  lon: number,
  disciplineRaw: string
): Promise<{ status: number; body: Record<string, unknown> }> {
  const discipline = (disciplineRaw || 'BRANDWEER').toUpperCase();
  if (!isValidNlCoord(lat, lon)) {
    return { status: 400, body: { error: 'Ongeldige coördinaten.' } };
  }

  const cacheKey = `${lat.toFixed(3)},${lon.toFixed(3)}:${discipline}`;
  const cached = stationCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { status: 200, body: cached.data as Record<string, unknown> };
  }

  let amenityFilter = '["amenity"="fire_station"]';
  if (discipline === 'AMBULANCE') amenityFilter = '["emergency"="ambulance_station"]';
  else if (discipline === 'POLITIE') amenityFilter = '["amenity"="police"]';
  else if (discipline === 'KNRM') amenityFilter = '["emergency"="lifeboat_station"]';
  else if (discipline === 'TRAUMAHELI') amenityFilter = '["aeroway"="helipad"]';

  const radius = discipline === 'TRAUMAHELI' || discipline === 'KNRM' ? 40000 : 12000;
  const overpassQuery = `[out:json][timeout:6];(node${amenityFilter}(around:${radius},${lat},${lon});way${amenityFilter}(around:${radius},${lat},${lon}););out center 8;`;
  const overpassUrl = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(overpassQuery)}`;

  try {
    const r = await fetchWithTimeout(overpassUrl, 7000);
    if (!r.ok) throw new Error(`Overpass HTTP ${r.status}`);
    const json = (await r.json()) as {
      elements?: Array<{
        id: number;
        lat?: number;
        lon?: number;
        center?: { lat: number; lon: number };
        tags?: Record<string, string>;
      }>;
    };
    const candidates = (json.elements || [])
      .map((el) => {
        const sLat = el.lat ?? el.center?.lat;
        const sLon = el.lon ?? el.center?.lon;
        if (!isValidNlCoord(sLat, sLon)) return null;
        const name =
          el.tags?.name ||
          el.tags?.operator ||
          (discipline === 'BRANDWEER'
            ? 'Brandweerkazerne'
            : discipline === 'AMBULANCE'
              ? 'Ambulancepost'
              : discipline === 'POLITIE'
                ? 'Politiebureau'
                : discipline === 'KNRM'
                  ? 'KNRM Reddingstation'
                  : 'Helikopterlandingsplaats (MMT)');
        const dLat = (sLat! - lat) * 111.32;
        const dLon = (sLon! - lon) * 111.32 * Math.cos((lat * Math.PI) / 180);
        const distKm = Math.sqrt(dLat * dLat + dLon * dLon);
        return {
          name,
          lat: sLat!,
          lon: sLon!,
          city: el.tags?.['addr:city'] || '',
          distKm: Number(distKm.toFixed(2)),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => a.distKm - b.distKm);

    const payload = { station: candidates[0] || null, candidates: candidates.slice(0, 4) };
    stationCache.set(cacheKey, { data: payload, expiresAt: Date.now() + STATION_TTL_MS });
    return { status: 200, body: payload };
  } catch {
    return {
      status: 502,
      body: { error: 'Overpass tijdelijk onbereikbaar', station: null, candidates: [] },
    };
  }
}

export async function fetchRoute(
  fromLat: number,
  fromLon: number,
  toLat: number,
  toLon: number
): Promise<{ status: number; body: Record<string, unknown> }> {
  if (!isValidNlCoord(fromLat, fromLon) || !isValidNlCoord(toLat, toLon)) {
    return { status: 400, body: { error: 'Ongeldige routecoördinaten.' } };
  }

  const cacheKey = `${fromLat.toFixed(4)},${fromLon.toFixed(4)}->${toLat.toFixed(4)},${toLon.toFixed(4)}`;
  const cached = routeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { status: 200, body: cached.data as Record<string, unknown> };
  }

  const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${fromLon},${fromLat};${toLon},${toLat}?overview=full&geometries=geojson`;
  try {
    const r = await fetchWithTimeout(osrmUrl, 7000);
    if (!r.ok) throw new Error(`OSRM HTTP ${r.status}`);
    const json = (await r.json()) as {
      routes?: Array<{
        distance: number;
        duration: number;
        geometry?: { coordinates: Array<[number, number]> };
      }>;
    };
    const route = json.routes?.[0];
    if (!route) {
      return { status: 404, body: { error: 'Geen route gevonden.' } };
    }
    const payload = {
      distanceMeters: Math.round(route.distance),
      durationSeconds: Math.round(route.duration),
      coordinates: (route.geometry?.coordinates || []).map(
        ([lon, lat]) => [lat, lon] as [number, number]
      ),
    };
    routeCache.set(cacheKey, { data: payload, expiresAt: Date.now() + ROUTE_TTL_MS });
    return { status: 200, body: payload };
  } catch {
    return { status: 502, body: { error: 'OSRM routeberekening tijdelijk onbereikbaar.' } };
  }
}
