import { XMLParser } from 'fast-xml-parser';
import crypto from 'crypto';
import { isAllowedUpstreamUrl, sanitizeHttpUrlServer } from './auth.js';

// Minimal cross-runtime HTTP interfaces compatible with Vercel Node Serverless Functions
// without adding extra @vercel/node dependencies.
export interface ApiRequest {
  method?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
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

// Strict allowlist of Dutch P2000 feeds (prevents SSRF)
export const ALLOWED_FEEDS: Record<
  string,
  { url: string; sourceName: string; defaultDiscipline?: string; multiFormat?: boolean }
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

const ADSB_URLS = [
  'https://api.adsb.lol/v2/point/52.1326/5.2913/160',
  'https://opendata.adsb.fi/api/v2/lat/52.1326/lon/5.2913/dist/160',
];

const NL_AIR_SUPPORT_HEX = new Set([
  '4857b3', '484157', '48605b', '48605c', '485e49', '4844c2',
  '484160', '484144', '48416f', '484150', '4853e2', '4853f6',
  '484a91', '484a92', '484a93', '484a94', '484a95', '484a96',
  '484a97', '484a98', '484a99',
]);

const NL_AIR_SUPPORT_REG_RE = /^(PH-TTR|PH-LLN|PH-UMC|PH-DOC|PH-MAA|PH-OOP|PH-HOW|PH-PX[A-Z])$/i;
const NL_AIR_SUPPORT_CALLSIGN_RE = /(LIFEL|LL[1-4]\b|MEDIC|ZXP|ZULU|POLIC)/i;

const AIR_SUPPORT_TEXT_RE =
  /\b(mmt|lifeliner|life-liner|traumaheli|medic\s?01|zulu|zxp|ph-px[a-z]|politieheli|luchtvaartpolitie|luchtsteun)\b/i;

type CacheEntry<T> = { data: T; expiresAt: number };
const rssCache = new Map<string, CacheEntry<unknown>>();
const geoCache = new Map<string, CacheEntry<unknown>>();
const stationCache = new Map<string, CacheEntry<unknown>>();
const routeCache = new Map<string, CacheEntry<unknown>>();
let adsbCache: CacheEntry<unknown> | null = null;

// In-flight request deduplication maps so simultaneous users share one upstream call
const inFlightFeeds = new Map<string, Promise<{ items: ParsedIncident[]; offlineReason?: string }>>();
const inFlightCombined = new Map<string, Promise<{ status: number; body: Record<string, unknown> }>>();
let inFlightAdsb: Promise<{ status: number; body: Record<string, unknown> }> | null = null;

const RSS_TTL_MS = 18_000;
const ADSB_TTL_MS = 12_000;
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
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const S_ZULU_RE =
  /\b(politie\s*zulu|zulu|zxp\s*\d*|ph-px[a-z]|politieheli(?:kopter)?|luchtvaartpolitie)\b/i;
const S_HELI_CALLSIGN_RE = /\b(13[-\s]?991|17[-\s]?992|08[-\s]?993|01[-\s]?994)\b/;
const S_MMT_AUTO_CALLSIGN_RE = /\b(13[-\s]?901|17[-\s]?902|17[-\s]?901|08[-\s]?903|01[-\s]?904)\b/;
const S_AIR_GENERAL_RE =
  /\b(mmt|lifeliner|life-liner|traumaheli(?:kopter)?|medic\s?01|luchtsteun|mobiel\s+medisch)\b/i;
const S_MMT_AUTO_EXPLICIT_RE =
  /\b(?:mmt\s*\(\s*auto\s*\)|lifeliner\s*\d?\s*\(\s*auto\s*\))|\b(?:mmt[\s-]*voertuig|mmt[\s-]*dienstauto|dienstauto|per\s+auto|met\s+de\s+auto|over\s+de\s+weg|grondgebonden|i\.?\s*p\.?\s*v\.?\s*(?:de\s+)?heli|geen\s+heli|heli(?:kopter)?\s+(?:niet\s+beschikbaar|gecancell?e?d|geannuleerd))\b/i;
const S_MMT_AUTO_PLAIN_RE = /\bmmt[\s-]+auto\b/i;
const S_INCIDENT_AUTO_FP_RE =
  /\b(?:mmt[\s-]+)?auto\s+(?:te\s+water|in\s+(?:het\s+)?water|in\s+(?:de\s+)?sloot|op\s+(?:de\s+)?kop|over\s+de\s+kop|in\s+brand|tegen|aanrijding|botsing|fiets|bekneld|ongeval)\b|\baanrijding\s+auto[\s-]+fiets\b/i;

function sClassifyAirSupport(text: string): { kind: 'zulu' | 'heli' | 'mmt_auto' | 'none'; label?: string } {
  if (S_ZULU_RE.test(text)) return { kind: 'zulu', label: 'Politie Zulu' };
  if (S_HELI_CALLSIGN_RE.test(text)) return { kind: 'heli' };
  if (S_MMT_AUTO_CALLSIGN_RE.test(text)) return { kind: 'mmt_auto', label: 'MMT-auto' };
  if (S_AIR_GENERAL_RE.test(text) || AIR_SUPPORT_TEXT_RE.test(text)) {
    if (S_MMT_AUTO_EXPLICIT_RE.test(text)) return { kind: 'mmt_auto', label: 'MMT-auto' };
    if (S_MMT_AUTO_PLAIN_RE.test(text) && !S_INCIDENT_AUTO_FP_RE.test(text)) {
      return { kind: 'mmt_auto', label: 'MMT-auto' };
    }
    return { kind: 'heli' };
  }
  return { kind: 'none' };
}

const S_UPPER_CODES = new Set([
  'a0', 'a1', 'a2', 'b1', 'b2', 'p1', 'p2', 'p3',
  'mmt', 'oms', 'pac', 'hv', 'brw', 'ambu', 'pol',
  'ovd', 'hofd', 'knrm', 'ts', 'rv', 'hw', 'al', 'db', 'wo', 'co',
  'ibgs', 'ags', 'sigma', 'vws', 'aed', 'cpr', 'rit', 'bon',
]);

const S_CAP_KEYWORDS: Record<string, string> = {
  prio: 'Prio',
  lifeliner: 'Lifeliner',
  zulu: 'Zulu',
  woningbrand: 'Woningbrand',
  buitenbrand: 'Buitenbrand',
  voertuigbrand: 'Voertuigbrand',
  autobrand: 'Autobrand',
  schoorsteenbrand: 'Schoorsteenbrand',
  containerbrand: 'Containerbrand',
  bermbrand: 'Bermbrand',
  gebouwbrand: 'Gebouwbrand',
  industriebrand: 'Industriebrand',
  bosbrand: 'Bosbrand',
  reanimatie: 'Reanimatie',
  brandweer: 'Brandweer',
  ambulance: 'Ambulance',
  politie: 'Politie',
  traumaheli: 'Traumaheli',
  ongeval: 'Ongeval',
  aanrijding: 'Aanrijding',
  steekpartij: 'Steekpartij',
  stormschade: 'Stormschade',
  gaslucht: 'Gaslucht',
  wateroverlast: 'Wateroverlast',
  stankoverlast: 'Stankoverlast',
  assistentie: 'Assistentie',
  nacontrole: 'Nacontrole',
  meting: 'Meting',
  medic: 'Medic',
};

function sFormatAlertTitle(raw: string, street?: string, city?: string): string {
  let text = (raw || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  text = text.replace(/\b([a-z]{2,4})-(\d{2}|[bgpz])\b/gi, (_, p1: string, p2: string) =>
    `${p1.toUpperCase()}-${p2.toUpperCase()}`
  );
  text = text.replace(/\b([an])(\d{1,3})\b/gi, (_, p1: string, p2: string) =>
    `${p1.toUpperCase()}${p2}`
  );
  text = text.replace(/\b([a-zA-ZÀ-ÿ0-9]+)\b/g, (word) => {
    const lower = word.toLowerCase();
    if (S_UPPER_CODES.has(lower)) return word.toUpperCase();
    if (S_CAP_KEYWORDS[lower]) return S_CAP_KEYWORDS[lower];
    return word;
  });
  const places = [street, city]
    .map((p) => (p || '').trim())
    .filter((p) => p.length >= 2 && p.toLowerCase() !== 'nederland' && p.toLowerCase() !== 'onbekend');
  for (const place of places) {
    const nice = place.charAt(0).toUpperCase() + place.slice(1);
    const esc = place.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|[\\s(\\[,:;\\-—·/])${esc}(?=$|[\\s)\\],:;\\-—·/])`, 'gi');
    text = text.replace(re, (_, prefix: string) => `${prefix}${nice}`);
  }
  text = text.replace(/(^|[\(\[:\-·—]\s*)([a-zà-ÿ])/g, (_, prefix: string, ch: string) =>
    `${prefix}${ch.toUpperCase()}`
  );
  return text;
}

function detectDiscipline(text: string, fallback?: string): string {
  const lower = text.toLowerCase();
  const air = sClassifyAirSupport(text);
  if (air.kind === 'zulu' || air.kind === 'heli') {
    return 'TRAUMAHELI';
  }
  if (air.kind === 'mmt_auto') {
    return 'AMBULANCE';
  }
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
    /\b(?:Medic|MEDIC)\s?01\b/gi,
    /\b(?:Zulu|ZULU)\s?\d{0,2}\b/gi,
    /\bPH-PX[A-Z]\b/gi,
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
  { keywords: ['groningen', 'delfzijl', 'veendam', 'hoogezand', 'winschoten', 'appingedam', 'eelde'], region: 'Groningen', province: 'Groningen' },
  { keywords: ['leeuwarden', 'sneek', 'heerenveen', 'drachten', 'harlingen', 'dokkum', 'ameland', 'terschelling'], region: 'Fryslân', province: 'Friesland' },
  { keywords: ['assen', 'emmen', 'hoogeveen', 'meppel', 'coevorden'], region: 'Drenthe', province: 'Drenthe' },
  { keywords: ['zwolle', 'deventer', 'kampen', 'hardenberg', 'steenwijk', 'raalte'], region: 'IJsselland', province: 'Overijssel' },
  { keywords: ['enschede', 'hengelo', 'almelo', 'oldenzaal', 'rijssen', 'haaksbergen'], region: 'Twente', province: 'Overijssel' },
  { keywords: ['apeldoorn', 'zutphen', 'harderwijk', 'ede', 'barneveld', 'wageningen', 'nunspeet'], region: 'Noord- en Oost-Gelderland', province: 'Gelderland' },
  { keywords: ['arnhem', 'doetinchem', 'zevenaar', 'winterswijk', 'rheden', 'duiven'], region: 'Gelderland-Midden', province: 'Gelderland' },
  { keywords: ['nijmegen', 'tiel', 'wijchen', 'culemborg', 'zaltbommel', 'bemmel', 'beuningen'], region: 'Gelderland-Zuid', province: 'Gelderland' },
  { keywords: ['almere', 'lelystad', 'dronten', 'emmeloord', 'zeewolde', 'urk', 'luttelgeest'], region: 'Flevoland', province: 'Flevoland' },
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
  { keywords: ['eindhoven', 'helmond', 'veldhoven', 'valkenswaard', 'geldrop', 'best', 'nuenen', 'deurne', 'volkel'], region: 'Brabant-Zuidoost', province: 'Noord-Brabant' },
  { keywords: ['venlo', 'roermond', 'weert', 'venray', 'tegelen', 'horst'], region: 'Limburg-Noord', province: 'Limburg' },
  { keywords: ['maastricht', 'heerlen', 'sittard', 'geleen', 'kerkrade', 'valkenburg', 'landgraaf', 'brunssum'], region: 'Zuid-Limburg', province: 'Limburg' },
];

const INVALID_CITY_WORDS = new Set([
  'nederland',
  'onbekend',
  'unknown',
  'meldkamer',
  'ambulance',
  'brandweer',
  'politie',
  'traumaheli',
  'lifeliner',
  'bon',
  'dia',
  'vws',
  'rit',
  'prio',
  'info',
  'al',
  'ts',
  'hv',
]);

function normalizeCityCandidate(raw: string): string {
  const cleaned = raw
    .replace(/\b\d{4}\s?[A-Z]{2}\b/g, '')
    .replace(/\b\d{5,7}\b/g, '')
    .replace(/[.,:;()[\]]+/g, '')
    .trim();
  if (cleaned.length < 2 || cleaned.length > 32) return '';
  if (INVALID_CITY_WORDS.has(cleaned.toLowerCase())) return '';
  if (!/^[A-Za-zÀ-ÿ'’\-\s]+$/.test(cleaned)) return '';
  return cleaned;
}

function inferRegionProvince(text: string): { region: string; province: string } {
  const lower = text.toLowerCase();
  for (const entry of KNOWN_REGIONS) {
    if (entry.keywords.some((k) => lower.includes(k))) {
      return { region: entry.region, province: entry.province };
    }
  }
  return { region: '', province: 'Onbekend' };
}

function parseAddressDetails(
  title: string,
  desc: string
): { street: string; postalCode: string; city: string; municipality: string; road: string; readableSummary: string } {
  const combined = `${title} ${desc}`;

  // Road number (A1, A2 Re 14.2, N201, etc.)
  const roadMatch = combined.match(/\b([AN]\d{1,3}(?:\s?(?:Re|Li)\s?\d+[,.]?\d*)?)\b/);
  const road = roadMatch ? roadMatch[1].trim() : '';

  // Dutch postcode regex
  const pcMatch = combined.match(/\b(\d{4}\s?[A-Z]{2})\b/);
  const postalCode = pcMatch ? pcMatch[1].replace(/\s+/, ' ').trim().toUpperCase() : '';

  // Municipality / Gemeente label if explicitly present
  let municipality = '';
  const gemMatch = combined.match(/\b(?:gem(?:eente)?\.?)\s+([A-ZÀ-ÿ][A-Za-zÀ-ÿ'’\-\s]{1,26})/i);
  if (gemMatch) {
    municipality = normalizeCityCandidate(gemMatch[1]);
  }

  // Street name + optional house number
  let street = '';
  let city = '';

  // Format like "Brandweer met spoed · Zuideropgaande, Hollandscheveld"
  const dotCommaMatch = title.match(/·\s*([^,·]{3,42}),\s*([A-ZÀ-ÿ][A-Za-zÀ-ÿ'’\-\s]{1,28})$/);
  if (dotCommaMatch) {
    street = dotCommaMatch[1].replace(/\b\d{7}\b/g, '').trim();
    city = normalizeCityCandidate(dotCommaMatch[2]);
  }

  if (!street) {
    const streetPatterns = [
      /([A-ZÀ-ÿ][a-zà-ÿA-ZÀ-ÿ'’\-]+(?:\s+[a-zà-ÿA-ZÀ-ÿ'’\-]+){0,2}(?:straat|laan|weg|plein|gracht|singel|dijk|kade|pad|steeg|dreef|markt|baan)(?:\s+\d{1,4}[a-zA-Z]?)?)\b/,
      /([A-ZÀ-ÿ][a-zà-ÿA-ZÀ-ÿ'’\-]+\s+\d{1,4}[a-zA-Z]?)\b/,
    ];
    for (const re of streetPatterns) {
      const m = desc.match(re) || title.match(re);
      if (m) {
        const candidate = m[1].trim();
        if (!city || candidate.toLowerCase() !== city.toLowerCase()) {
          street = candidate;
          break;
        }
      }
    }
  }

  // City extraction: priority -> "in/te <Plaats>", "postcode <Plaats>", structured split, known keywords
  if (!city) {
    const inMatch = combined.match(/\b(?:in|te)\s+([A-ZÀ-ÿ][A-Za-zÀ-ÿ'’\-\s]{1,28})(?=\s*(?:[,.;·:\-]|$|\b\d{4}|\b\d{7}))/);
    if (inMatch) {
      city = normalizeCityCandidate(inMatch[1]);
    }
  }

  if (!city && postalCode) {
    const afterPc = combined.match(/\b\d{4}\s?[A-Z]{2}\s+([A-ZÀ-ÿ][A-Za-zÀ-ÿ'’\-]{1,26}(?:\s+[A-Za-zÀ-ÿ'’\-]{1,16}){0,2})/);
    if (afterPc) {
      city = normalizeCityCandidate(afterPc[1]);
    }
  }

  if (!city) {
    const parts = title.split(/\s[-–—:]\s/).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      const candidateCity = normalizeCityCandidate(parts[parts.length - 1]);
      if (candidateCity) city = candidateCity;
      if (!street && parts.length >= 3) {
        street = parts[parts.length - 2].replace(/\b\d{7}\b/g, '').trim();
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

  // Check if title is like "a1 luttelgeest 209161" -> extract city token
  if (!city) {
    const a1Match = title.match(/\b(?:A1|A2|B1|B2|P\s?1|P\s?2|P\s?3)\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’\-]{2,24})\s+\d{5,7}\b/i);
    if (a1Match) {
      const c = normalizeCityCandidate(a1Match[1]);
      if (c) city = c.charAt(0).toUpperCase() + c.slice(1);
    }
  }

  // Never allow "Nederland" as fake city
  if (INVALID_CITY_WORDS.has(city.toLowerCase())) {
    city = '';
  }

  const readableSummary = desc
    .replace(/\b\d{7}\b/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return { street, postalCode, city, municipality, road, readableSummary };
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
  postalCode?: string;
  city: string;
  municipality?: string;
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
  groupedRawMessages?: string[];
  sources?: string[];
  subLabel?: string;
  sourceName: string;
  sourceUrl: string;
}

export interface SourceStatus {
  source: string;
  sourceName: string;
  ok: boolean;
  count: number;
  message?: string;
}

function buildIncident(params: {
  rawTitle: string;
  rawDesc: string;
  sourceName: string;
  defaultDiscipline?: string;
  pubDateStr?: string;
  safeUrl?: string;
  guid?: string;
  lat?: number;
  lon?: number;
}): ParsedIncident | null {
  const rawTitle = stripHtml(params.rawTitle);
  const rawDesc = stripHtml(params.rawDesc);
  if (!rawTitle && !rawDesc) return null;

  const fullText = `${rawTitle} ${rawDesc}`;
  const airClass = sClassifyAirSupport(fullText);
  const discipline = detectDiscipline(fullText, params.defaultDiscipline);
  const { priority, priorityCode } = detectPriority(fullText, discipline);
  const capcodes = extractCapcodes(fullText);
  const callSigns = extractCallSigns(fullText);
  const { street, postalCode, city, municipality, road, readableSummary } = parseAddressDetails(
    rawTitle,
    rawDesc
  );
  const { region, province } = inferRegionProvince(`${rawTitle} ${rawDesc} ${city} ${municipality}`);
  const formattedTitle = sFormatAlertTitle(
    rawTitle || readableSummary.slice(0, 120),
    street,
    city
  );

  const parsedTime = params.pubDateStr ? Date.parse(params.pubDateStr) : NaN;
  const timestamp = Number.isFinite(parsedTime) ? parsedTime : Date.now();
  const timeDisplay = new Date(timestamp).toLocaleTimeString('nl-NL', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'Europe/Amsterdam',
  });

  const exactLocation = isValidNlCoord(params.lat, params.lon);
  const safeUrl = sanitizeHttpUrlServer(params.safeUrl);
  const idSeed = `${params.guid || safeUrl || rawTitle}|${timestamp}`;
  const incidentId = sha256Hex(idSeed);

  return {
    incidentId,
    title: formattedTitle || rawTitle || readableSummary.slice(0, 120),
    readableSummary: readableSummary || '',
    rawMessage: rawDesc || rawTitle,
    discipline,
    priority,
    priorityCode,
    street,
    ...(postalCode ? { postalCode } : {}),
    city,
    ...(municipality ? { municipality } : {}),
    region,
    province,
    road,
    timeDisplay,
    incidentTimestampMillis: timestamp,
    ...(exactLocation ? { latitude: params.lat, longitude: params.lon } : {}),
    exactLocation,
    capcodes,
    callSigns,
    ...(airClass.label ? { subLabel: airClass.label } : {}),
    sourceName: params.sourceName,
    sourceUrl: safeUrl,
  };
}

function parseRssXml(xmlText: string, sourceName: string, defaultDiscipline?: string): ParsedIncident[] {
  const parsed = xmlParser.parse(xmlText);
  const channel = parsed?.rss?.channel || parsed?.feed;
  if (!channel) return [];
  const rawItems = channel.item || channel.entry || [];
  const items: Record<string, unknown>[] = Array.isArray(rawItems) ? rawItems : [rawItems];

  const out: ParsedIncident[] = [];
  for (const item of items.slice(0, 80)) {
    const rawTitle = String(item.title ?? '');
    const rawDesc = String(item.description ?? item.summary ?? item.content ?? '');
    let lat = parseCoord(item['geo:lat']);
    let lon = parseCoord(item['geo:long']);
    if ((lat === undefined || lon === undefined) && typeof item['georss:point'] === 'string') {
      const [la, lo] = item['georss:point'].trim().split(/\s+/);
      lat = parseCoord(la);
      lon = parseCoord(lo);
    }
    const linkObj = item.link as string | { '@_href'?: string } | undefined;
    const rawLink = typeof linkObj === 'string' ? linkObj : linkObj?.['@_href'] ?? '';
    const guid =
      typeof item.guid === 'string'
        ? item.guid
        : item.guid && typeof item.guid === 'object'
          ? String((item.guid as Record<string, unknown>)['#text'] ?? '')
          : '';
    const built = buildIncident({
      rawTitle,
      rawDesc,
      sourceName,
      defaultDiscipline,
      pubDateStr: String(item.pubDate ?? item.updated ?? item.published ?? ''),
      safeUrl: rawLink,
      guid,
      lat,
      lon,
    });
    if (built) out.push(built);
  }
  return out;
}

function parseJsonFeed(jsonText: string, sourceName: string, defaultDiscipline?: string): ParsedIncident[] {
  try {
    const data = JSON.parse(jsonText) as unknown;
    const arr = Array.isArray(data)
      ? data
      : typeof data === 'object' && data !== null
        ? (data as Record<string, unknown>).items ||
          (data as Record<string, unknown>).alerts ||
          (data as Record<string, unknown>).data ||
          (data as Record<string, unknown>).meldingen ||
          []
        : [];
    if (!Array.isArray(arr)) return [];

    const out: ParsedIncident[] = [];
    for (const raw of arr.slice(0, 80)) {
      if (typeof raw !== 'object' || raw === null) continue;
      const item = raw as Record<string, unknown>;
      const title = String(item.title ?? item.melding ?? item.message ?? item.text ?? '');
      const desc = String(item.description ?? item.details ?? item.rawMessage ?? item.body ?? '');
      const built = buildIncident({
        rawTitle: title,
        rawDesc: desc,
        sourceName,
        defaultDiscipline,
        pubDateStr: String(item.pubDate ?? item.timestamp ?? item.date ?? item.createdAt ?? ''),
        safeUrl: String(item.url ?? item.link ?? ''),
        guid: String(item.id ?? item.guid ?? ''),
        lat: parseCoord(item.lat ?? item.latitude),
        lon: parseCoord(item.lon ?? item.lng ?? item.longitude),
      });
      if (built) out.push(built);
    }
    return out;
  } catch {
    return [];
  }
}

function parseHtmlRows(htmlText: string, sourceName: string, defaultDiscipline?: string): {
  items: ParsedIncident[];
  isJsShell: boolean;
} {
  // Check for server-rendered alert rows (table <tr> or <article> / alert item divs)
  const out: ParsedIncident[] = [];
  const rowMatches = htmlText.match(/<(tr|article)[^>]*>[\s\S]*?<\/\1>/gi) || [];

  for (const row of rowMatches.slice(0, 60)) {
    const text = stripHtml(row);
    if (text.length < 18 || text.length > 500) continue;

    // Reject bare region/discipline filter rows (e.g. "Groningen Brandweer Ambulance Politie")
    const withoutMenuWords = text
      .replace(/\b(brandweer|ambulance|politie|lifeliner|mmt|knrm|kustwacht|traumaheli|alle|aan|uit)\b/gi, '')
      .replace(/[^A-Za-zÀ-ÿ0-9]/g, '');
    const hasPriorityOrCapOrTime =
      /\b(P\s?[123]|PRIO\s?[123]|A[12]|B[12])\b/i.test(text) ||
      /\b\d{7}\b/.test(text) ||
      /\b\d{2}:\d{2}(:\d{2})?\b/.test(text);

    if (!hasPriorityOrCapOrTime || withoutMenuWords.length < 8) continue;

    const hrefMatch = row.match(/href="(https?:\/\/[^"]+)"/i);
    const built = buildIncident({
      rawTitle: text.slice(0, 120),
      rawDesc: text,
      sourceName,
      defaultDiscipline,
      safeUrl: hrefMatch ? hrefMatch[1] : '',
    });
    if (built) out.push(built);
  }

  const looksLikeSpaShell =
    out.length === 0 &&
    /(id="root"|id="app"|__NEXT_DATA__|window\.__NUXT__|<script[^>]+type="module"|<script[^>]+src=|enable JavaScript|JavaScript is required)/i.test(
      htmlText
    );

  return { items: out, isJsShell: looksLikeSpaShell || out.length === 0 };
}

// Keep upstream fetch timeout <= 7s so Vercel Hobby 10s limit returns cleanly
async function fetchWithTimeout(url: string, timeoutMs = 7000): Promise<globalThis.Response> {
  if (!isAllowedUpstreamUrl(url)) {
    throw new Error('Niet-toegestane bron-URL');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/rss+xml, application/xml, text/xml, application/json, text/html;q=0.8, */*;q=0.5',
      },
    });
    if (response.url && !isAllowedUpstreamUrl(response.url)) {
      throw new Error('Niet-toegestane doorverwijzing');
    }
    return response;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFeedAuto(feed: {
  url: string;
  sourceName: string;
  defaultDiscipline?: string;
  multiFormat?: boolean;
}): Promise<{ items: ParsedIncident[]; offlineReason?: string }> {
  const existing = inFlightFeeds.get(feed.url);
  if (existing) return existing;

  const task = (async (): Promise<{ items: ParsedIncident[]; offlineReason?: string }> => {
    const response = await fetchWithTimeout(feed.url, 7000);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const bodyText = await response.text();
    const trimmed = bodyText.trim();

    if (!feed.multiFormat) {
      return { items: parseRssXml(bodyText, feed.sourceName, feed.defaultDiscipline) };
    }

    // 1. JSON detection
    if (contentType.includes('application/json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
      const items = parseJsonFeed(bodyText, feed.sourceName, feed.defaultDiscipline);
      if (items.length > 0) return { items };
    }

    // 2. RSS / Atom XML detection
    if (
      contentType.includes('xml') ||
      trimmed.startsWith('<?xml') ||
      /<rss[\s>]|<feed[\s>]/i.test(trimmed.slice(0, 400))
    ) {
      const items = parseRssXml(bodyText, feed.sourceName, feed.defaultDiscipline);
      if (items.length > 0) return { items };
    }

    // 3. Server-rendered HTML table / article rows detection
    const { items, isJsShell } = parseHtmlRows(bodyText, feed.sourceName, feed.defaultDiscipline);
    if (items.length > 0) {
      return { items };
    }

    // Honest offline status if JS-only shell (never invent fake alerts)
    return {
      items: [],
      offlineReason: isJsShell
        ? 'Bron laadt meldingen via JavaScript (geen open RSS/JSON-feed)'
        : 'Geen open P2000-rijen gevonden op deze bron',
    };
  })().finally(() => {
    inFlightFeeds.delete(feed.url);
  });

  inFlightFeeds.set(feed.url, task);
  return task;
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
    const { items, offlineReason } = await fetchFeedAuto(feed);
    if (offlineReason && items.length === 0) {
      const payload = {
        source: sourceKey,
        sourceName: feed.sourceName,
        fetchedAt: Date.now(),
        offline: true,
        message: offlineReason,
        error: offlineReason,
        items: [],
      };
      rssCache.set(sourceKey, { data: payload, expiresAt: Date.now() + 60_000 });
      return { status: 200, body: payload };
    }
    const payload = {
      source: sourceKey,
      sourceName: feed.sourceName,
      fetchedAt: Date.now(),
      offline: false,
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
        offline: true,
        detail: err instanceof Error ? err.message : 'Onbekende fout',
        items: [],
      },
    };
  }
}

const SERVER_DEDUP_WINDOW_MS = 20 * 60_000;
const SERVER_STOPWORDS = new Set([
  'prio', 'brandweer', 'ambulance', 'politie', 'melding', 'spoed', 'met', 'grootst',
  'mogelijke', 'gepaste', 'geen', 'regio', 'adres', 'dienst', 'inzet', 'directe',
  'voor', 'naar', 'bij', 'een', 'het', 'van', 'aan', 'op', 'de', 'en', 'in', 'te',
]);

function sIsKnownCity(city?: string): boolean {
  if (!city) return false;
  const c = city.trim().toLowerCase();
  return c.length >= 2 && c !== 'nederland' && c !== 'onbekend' && c !== 'unknown';
}

function sIsAirSupport(inc: ParsedIncident): boolean {
  const res = sClassifyAirSupport(
    `${inc.title || ''} ${inc.readableSummary || ''} ${inc.rawMessage || ''} ${(inc.callSigns || []).join(' ')}`
  );
  return res.kind === 'zulu' || res.kind === 'heli';
}

function sNormStreet(raw?: string): string {
  if (!raw) return '';
  const s = raw
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\b\d{1,5}[a-z]?(?:-\d{1,5}[a-z]?)?\s*$/i, '')
    .replace(/^(?:van\s+der|van\s+de|het|de)\s+/i, '')
    .replace(/[^a-zà-ÿ0-9\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length >= 4 ? s : '';
}

function sFingerprint(inc: ParsedIncident): string {
  return `${inc.title || ''} ${inc.rawMessage || inc.readableSummary || ''}`
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\b(p2000\s+melding|directe\s+inzet|melding|dienst|prioriteit|prio|regio|adres)\b/gi, ' ')
    .replace(/\b(met\s+grootst\s+mogelijke\s+spoed|met\s+spoed|gepaste\s+spoed|geen\s+spoed)\b/gi, ' ')
    .replace(/\b(a\s?[012]|b\s?[12]|p\s?[123])\b/gi, ' ')
    .replace(/\b\d{7}\b/g, ' ')
    .replace(/\b(?:ts|as|rv|hw|ovd|hv|db|pm|al|wo|amb|mmt|zulu)?\s?\d{2}-\d{3,4}\b/gi, ' ')
    .replace(/[^a-zà-ÿ0-9\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sWords(inc: ParsedIncident): Set<string> {
  const txt = `${inc.title || ''} ${inc.readableSummary || ''} ${inc.rawMessage || ''}`
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\b\d{7}\b/g, ' ')
    .replace(/\b\d{2}-\d{3,4}\b/g, ' ')
    .replace(/[^a-zà-ÿ0-9\s]/gi, ' ');
  const out = new Set<string>();
  for (const t of txt.split(/\s+/)) {
    if (t.length >= 4 && !/^\d+$/.test(t) && !SERVER_STOPWORDS.has(t)) out.add(t);
  }
  return out;
}

function sUnique(arr: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of arr) {
    const clean = String(x || '').trim();
    if (!clean) continue;
    const k = clean.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(clean);
    }
  }
  return out;
}

function sPrioRank(p: number): number {
  return p === 1 ? 3 : p === 2 ? 2 : p === 3 ? 1 : 0;
}

function sEscalationRank(text?: string): number {
  const low = (text || '').toLowerCase();
  if (/\bgrip\s*[1-5r]?\b/.test(low)) return 4;
  if (/\bzeer\s+grote\s+brand\b/.test(low)) return 3;
  if (/\bgrote\s+brand\b/.test(low)) return 2;
  if (/\bmiddelbrand\b/.test(low)) return 1;
  return 0;
}

function sHasHouseNo(street?: string): boolean {
  return Boolean(street && /\b\d{1,5}[a-z]?\b/i.test(street));
}

function sDeduplicate(items: ParsedIncident[]): ParsedIncident[] {
  const sorted = [...items].sort((a, b) => b.incidentTimestampMillis - a.incidentTimestampMillis);
  const clusters: ParsedIncident[] = [];
  const metas: Array<{ fp: string; words: Set<string>; st: string; air: boolean; caps: Set<string> }> = [];

  for (const inc of sorted) {
    const im = {
      fp: sFingerprint(inc),
      words: sWords(inc),
      st: sNormStreet(inc.street),
      air: sIsAirSupport(inc),
      caps: new Set(inc.capcodes || []),
    };
    let hit = -1;
    if (inc.incidentId) {
      for (let i = 0; i < clusters.length; i++) {
        if (clusters[i].incidentId === inc.incidentId) { hit = i; break; }
      }
    }
    if (hit < 0) {
      for (let i = 0; i < clusters.length; i++) {
        const base = clusters[i];
        const bm = metas[i];
        const diff = Math.abs(base.incidentTimestampMillis - inc.incidentTimestampMillis);
        if (diff > SERVER_DEDUP_WINDOW_MS) continue;
      if (bm.air !== im.air) continue;
      const da = (base.discipline || '').toUpperCase();
      const db = (inc.discipline || '').toUpperCase();
      if (da && db && da !== 'OVERIG' && db !== 'OVERIG' && da !== 'ONBEKEND' && db !== 'ONBEKEND' && da !== db) continue;

      if (bm.fp.length >= 12 && bm.fp === im.fp) { hit = i; break; }
      const ckA = sIsKnownCity(base.city);
      const ckB = sIsKnownCity(inc.city);
      const sameCity = ckA && ckB && base.city.trim().toLowerCase() === inc.city.trim().toLowerCase();
      if (sameCity && bm.st.length >= 4 && bm.st === im.st) { hit = i; break; }
      if (sameCity && base.road && inc.road && base.road.trim().toUpperCase().split(/\s+/)[0] === inc.road.trim().toUpperCase().split(/\s+/)[0]) {
        hit = i; break;
      }

      let shared = 0;
      for (const w of bm.words) if (im.words.has(w)) shared += 1;
      const union = bm.words.size + im.words.size - shared;
      const jaccard = union > 0 ? shared / union : 0;

      if (diff <= 5 * 60_000 && shared >= 1 && jaccard >= 0.35 && bm.caps.size > 0 && im.caps.size > 0) {
        let capShared = false;
        for (const c of bm.caps) if (im.caps.has(c)) { capShared = true; break; }
        if (capShared) { hit = i; break; }
      }
      if (sameCity && (shared >= 3 || (shared >= 2 && jaccard >= 0.45))) { hit = i; break; }
      if ((!ckA || !ckB) && diff <= 10 * 60_000 && shared >= 3 && jaccard >= 0.65) { hit = i; break; }
      }
    }

    if (hit >= 0) {
      const base = clusters[hit];
      const basePrio = sPrioRank(base.priority) >= sPrioRank(inc.priority);
      const exact =
        base.exactLocation && typeof base.latitude === 'number' && typeof base.longitude === 'number'
          ? base
          : inc.exactLocation && typeof inc.latitude === 'number' && typeof inc.longitude === 'number'
            ? inc
            : null;
      let street = base.street || '';
      if (!street && inc.street) street = inc.street;
      else if (inc.street && !sHasHouseNo(street) && sHasHouseNo(inc.street)) street = inc.street;
      const sources = sUnique([...(base.sources || [base.sourceName]), ...(inc.sources || [inc.sourceName])]);
      const baseEsc = sEscalationRank(`${base.title} ${base.rawMessage}`);
      const incEsc = sEscalationRank(`${inc.title} ${inc.rawMessage}`);
      const bestTitle =
        incEsc > baseEsc
          ? inc.title || base.title
          : baseEsc > incEsc
            ? base.title || inc.title
            : base.title.length >= inc.title.length
              ? base.title
              : inc.title;
      const merged: ParsedIncident = {
        ...base,
        title: bestTitle,
        readableSummary: base.readableSummary.length >= inc.readableSummary.length ? base.readableSummary : inc.readableSummary,
        discipline: base.discipline && base.discipline !== 'OVERIG' ? base.discipline : inc.discipline,
        priority: basePrio ? base.priority : inc.priority,
        priorityCode: basePrio ? base.priorityCode : inc.priorityCode,
        street,
        ...(base.postalCode || inc.postalCode ? { postalCode: base.postalCode || inc.postalCode } : {}),
        city: sIsKnownCity(base.city) ? base.city : sIsKnownCity(inc.city) ? inc.city : '',
        ...(base.municipality || inc.municipality ? { municipality: base.municipality || inc.municipality } : {}),
        region: base.region && base.region !== 'Nederland' ? base.region : inc.region,
        province: base.province || inc.province,
        road: base.road || inc.road,
        incidentTimestampMillis: Math.max(base.incidentTimestampMillis, inc.incidentTimestampMillis),
        ...(exact ? { latitude: exact.latitude, longitude: exact.longitude, exactLocation: true } : { exactLocation: false }),
        callSigns: sUnique([...(base.callSigns || []), ...(inc.callSigns || [])]),
        capcodes: sUnique([...(base.capcodes || []), ...(inc.capcodes || [])]),
        groupedRawMessages: sUnique([...(base.groupedRawMessages || [base.rawMessage]), ...(inc.groupedRawMessages || [inc.rawMessage])]),
        sources,
        sourceName: sources.join(' + '),
        sourceUrl: base.sourceUrl || inc.sourceUrl,
        ...(base.subLabel || inc.subLabel ? { subLabel: base.subLabel || inc.subLabel } : {}),
      };
      merged.title = sFormatAlertTitle(merged.title, merged.street, merged.city);
      clusters[hit] = merged;
      metas[hit] = {
        fp: sFingerprint(merged),
        words: sWords(merged),
        st: sNormStreet(merged.street),
        air: sIsAirSupport(merged),
        caps: new Set(merged.capcodes || []),
      };
    } else {
      clusters.push({
        ...inc,
        groupedRawMessages: sUnique(inc.groupedRawMessages || [inc.rawMessage]),
        sources: sUnique(inc.sources || [inc.sourceName]),
      });
      metas.push(im);
    }
  }
  return clusters.sort((a, b) => b.incidentTimestampMillis - a.incidentTimestampMillis);
}

function toCitySlug(rawCity?: string): string {
  if (!rawCity) return '';
  const slug = rawCity
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return /^[a-z0-9-]{2,60}$/.test(slug) ? slug : '';
}

const SERVER_REGION_SLUGS: Record<string, string> = {
  groningen: 'groningen',
  'fryslan': 'friesland',
  'fryslân': 'friesland',
  friesland: 'friesland',
  drenthe: 'drenthe',
  ijsselland: 'ijsselland',
  twente: 'twente',
  'noord- en oost-gelderland': 'noord-en-oost-gelderland',
  'noord-en-oost-gelderland': 'noord-en-oost-gelderland',
  'gelderland-midden': 'gelderland-midden',
  'gelderland-zuid': 'gelderland-zuid',
  flevoland: 'flevoland',
  utrecht: 'utrecht',
  'noord-holland noord': 'noord-holland-noord',
  'noord-holland-noord': 'noord-holland-noord',
  kennemerland: 'kennemerland',
  'amsterdam-amstelland': 'amsterdam-amstelland',
  'zaanstreek-waterland': 'zaanstreek-waterland',
  'gooi en vechtstreek': 'gooi-en-vechtstreek',
  'gooi-en-vechtstreek': 'gooi-en-vechtstreek',
  haaglanden: 'haaglanden',
  'hollands midden': 'hollands-midden',
  'hollands-midden': 'hollands-midden',
  'rotterdam-rijnmond': 'rotterdam-rijnmond',
  'zuid-holland zuid': 'zuid-holland-zuid',
  'zuid-holland-zuid': 'zuid-holland-zuid',
  zeeland: 'zeeland',
  'midden- en west-brabant': 'midden-en-west-brabant',
  'midden-en-west-brabant': 'midden-en-west-brabant',
  'brabant-noord': 'brabant-noord',
  'brabant-zuidoost': 'brabant-zuidoost',
  'limburg-noord': 'limburg-noord',
  'zuid-limburg': 'limburg-zuid',
  'limburg-zuid': 'limburg-zuid',
};

function toRegionSlug(rawRegion?: string): string {
  if (!rawRegion) return '';
  const low = rawRegion.trim().toLowerCase();
  if (SERVER_REGION_SLUGS[low]) return SERVER_REGION_SLUGS[low];
  const normalized = toCitySlug(low);
  return SERVER_REGION_SLUGS[normalized] || '';
}

function splitListParam(raw?: string, maxItems = 6): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,;]+/)) {
    const clean = part.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
      if (out.length >= maxItems) break;
    }
  }
  return out;
}

export async function fetchRssCombined(opts?: {
  city?: string;
  regions?: string;
  disciplines?: string;
}): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  const cityParts = splitListParam(opts?.city, 6);
  const citySlugs = Array.from(
    new Set(
      cityParts
        .map((name) => ({ name, slug: toCitySlug(name) }))
        .filter((e) => Boolean(e.slug))
        .map((e) => `${e.slug}::${e.name}`)
    )
  ).map((pair) => {
    const idx = pair.indexOf('::');
    return { slug: pair.slice(0, idx), name: pair.slice(idx + 2) };
  });
  const uniqueCityEntries: Array<{ slug: string; name: string }> = [];
  const seenCitySlug = new Set<string>();
  for (const c of citySlugs) {
    if (!seenCitySlug.has(c.slug)) {
      seenCitySlug.add(c.slug);
      uniqueCityEntries.push(c);
    }
  }

  const regionParts = splitListParam(opts?.regions, 4);
  const uniqueRegionEntries: Array<{ slug: string; name: string }> = [];
  const seenRegSlug = new Set<string>();
  for (const r of regionParts) {
    const slug = toRegionSlug(r);
    if (slug && !seenRegSlug.has(slug)) {
      seenRegSlug.add(slug);
      uniqueRegionEntries.push({ slug, name: r });
    }
  }

  const discList = (opts?.disciplines || '')
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter((d) => d === 'brandweer' || d === 'ambulance' || d === 'politie' || d === 'knrm');
  const uniqueDiscs = Array.from(new Set(discList)).sort();
  // Fetch discipline feeds when 1..3 disciplines are selected (so e.g. brandweer middelbrand isn't pushed out of top 50)
  const useExtraDiscFeeds = uniqueDiscs.length >= 1 && uniqueDiscs.length <= 3;

  const cacheKey = `__combined__|c:${uniqueCityEntries.map((c) => c.slug).sort().join(',')}|r:${uniqueRegionEntries.map((r) => r.slug).sort().join(',')}|d:${useExtraDiscFeeds ? uniqueDiscs.join(',') : ''}`;
  const cached = rssCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { status: 200, body: cached.data as Record<string, unknown> };
  }
  const existingCombined = inFlightCombined.get(cacheKey);
  if (existingCombined) {
    return existingCombined;
  }

  const combinedTask = (async (): Promise<{ status: number; body: Record<string, unknown> }> => {

  const feedsToFetch: Array<{
    key: string;
    url: string;
    sourceName: string;
    defaultDiscipline?: string;
    multiFormat?: boolean;
  }> = [
    { key: 'all', ...ALLOWED_FEEDS.all },
    { key: 'sirenes', ...ALLOWED_FEEDS.sirenes },
  ];

  if (useExtraDiscFeeds) {
    for (const d of uniqueDiscs) {
      if (ALLOWED_FEEDS[d]) {
        feedsToFetch.push({ key: d, ...ALLOWED_FEEDS[d] });
      }
    }
  }

  for (const reg of uniqueRegionEntries) {
    feedsToFetch.push({
      key: `region:${reg.slug}`,
      url: `https://alarmeringen.nl/feeds/region/${reg.slug}.rss`,
      sourceName: `Alarmeringen.nl (${reg.name})`,
      multiFormat: true,
    });
  }

  for (const c of uniqueCityEntries) {
    feedsToFetch.push({
      key: `city:${c.slug}`,
      url: `https://alarmeringen.nl/feeds/city/${c.slug}.rss`,
      sourceName: `Alarmeringen.nl (${c.name})`,
      multiFormat: true,
    });
  }

  const results = await Promise.allSettled(
    feedsToFetch.map(async (feed) => {
      const { items, offlineReason } = await fetchFeedAuto(feed);
      return { feed, items, offlineReason };
    })
  );

  const rawMerged: ParsedIncident[] = [];
  const activeSources: string[] = [];
  const errors: string[] = [];
  const sourceStatuses: SourceStatus[] = [];

  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    const feed = feedsToFetch[i];
    if (r.status === 'fulfilled') {
      if (r.value.items.length > 0) {
        if (!activeSources.includes(feed.sourceName)) {
          activeSources.push(feed.sourceName);
        }
        sourceStatuses.push({
          source: feed.key,
          sourceName: feed.sourceName,
          ok: true,
          count: r.value.items.length,
        });
        rawMerged.push(...r.value.items);
      } else {
        const msg = r.value.offlineReason || 'Geen meldingen ontvangen';
        sourceStatuses.push({
          source: feed.key,
          sourceName: feed.sourceName,
          ok: false,
          count: 0,
          message: msg,
        });
        if (r.value.offlineReason) errors.push(`${feed.sourceName}: ${r.value.offlineReason}`);
      }
    } else {
      const msg = r.reason instanceof Error ? r.reason.message : 'Bron onbereikbaar';
      sourceStatuses.push({
        source: feed.key,
        sourceName: feed.sourceName,
        ok: false,
        count: 0,
        message: msg,
      });
      errors.push(`${feed.sourceName}: ${msg}`);
    }
  }

  const deduped = sDeduplicate(rawMerged).slice(0, 200);
  const payload = {
    fetchedAt: Date.now(),
    activeSources,
    sourceStatuses,
    errors,
    items: deduped,
  };
  if (deduped.length > 0) {
    rssCache.set(cacheKey, { data: payload, expiresAt: Date.now() + RSS_TTL_MS });
  }
  return { status: 200, body: payload };
  })().finally(() => {
    inFlightCombined.delete(cacheKey);
  });
  inFlightCombined.set(cacheKey, combinedTask);
  return combinedTask;
}

// ==========================================
// Live Dutch ADS-B Air Support tracking
// ==========================================
export interface AirSupportAircraftPayload {
  hex: string;
  registration: string;
  callsign: string;
  name: string;
  role: 'trauma' | 'police' | 'medical';
  lat: number;
  lon: number;
  altitudeMeters: number;
  speedKmh: number;
  heading: number;
  onGround: boolean;
  type: string;
}

function classifyDutchAircraft(ac: Record<string, unknown>): {
  match: boolean;
  name: string;
  role: 'trauma' | 'police' | 'medical';
} {
  const hex = String(ac.hex || '').toLowerCase().trim();
  const reg = String(ac.r || ac.reg || '').toUpperCase().trim();
  const flight = String(ac.flight || '').toUpperCase().trim();

  const matchesHex = NL_AIR_SUPPORT_HEX.has(hex);
  const matchesReg = NL_AIR_SUPPORT_REG_RE.test(reg);
  const matchesCs = NL_AIR_SUPPORT_CALLSIGN_RE.test(flight);

  if (!matchesHex && !matchesReg && !matchesCs) {
    return { match: false, name: '', role: 'trauma' };
  }

  // Friendly name mapping
  if (/PH-PX[A-Z]/i.test(reg) || /(ZXP|ZULU|POLIC)/i.test(flight)) {
    return {
      match: true,
      name: flight ? `Politie Zulu (${flight})` : `Politie Zulu (${reg || hex.toUpperCase()})`,
      role: 'police',
    };
  }
  if (/LIFELN?1|LL1/i.test(flight) || reg === 'PH-TTR' || reg === 'PH-UMC') {
    return { match: true, name: `Lifeliner 1 (${reg || flight})`, role: 'trauma' };
  }
  if (/LIFELN?2|LL2/i.test(flight) || reg === 'PH-LLN') {
    return { match: true, name: `Lifeliner 2 (${reg || flight})`, role: 'trauma' };
  }
  if (/LIFELN?3|LL3/i.test(flight) || reg === 'PH-DOC') {
    return { match: true, name: `Lifeliner 3 (${reg || flight})`, role: 'trauma' };
  }
  if (/LIFELN?4|LL4/i.test(flight) || reg === 'PH-MAA') {
    return { match: true, name: `Lifeliner 4 (${reg || flight})`, role: 'trauma' };
  }
  if (/MEDIC/i.test(flight) || reg === 'PH-HOW' || reg === 'PH-OOP') {
    return { match: true, name: `Medic 01 (${reg || flight})`, role: 'medical' };
  }

  return {
    match: true,
    name: flight || reg || `Luchtsteun (${hex.toUpperCase()})`,
    role: 'trauma',
  };
}

export async function fetchAirSupportAircraft(): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  if (adsbCache && adsbCache.expiresAt > Date.now()) {
    return { status: 200, body: adsbCache.data as Record<string, unknown> };
  }
  if (inFlightAdsb) {
    return inFlightAdsb;
  }

  inFlightAdsb = (async (): Promise<{ status: number; body: Record<string, unknown> }> => {

  let lastError = 'ADS-B bronnen tijdelijk onbereikbaar';
  for (const url of ADSB_URLS) {
    try {
      const r = await fetchWithTimeout(url, 6500);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const json = (await r.json()) as {
        ac?: Array<Record<string, unknown>>;
        aircraft?: Array<Record<string, unknown>>;
      };
      const list = Array.isArray(json.ac)
        ? json.ac
        : Array.isArray(json.aircraft)
          ? json.aircraft
          : [];
      const aircraft: AirSupportAircraftPayload[] = [];

      for (const ac of list) {
        const lat = parseCoord(ac.lat);
        const lon = parseCoord(ac.lon);
        if (lat === undefined || lon === undefined) continue;
        const info = classifyDutchAircraft(ac);
        if (!info.match) continue;

        const altRaw = ac.alt_baro;
        const onGround = altRaw === 'ground' || (typeof altRaw === 'number' && altRaw <= 50);
        const altFt = typeof altRaw === 'number' && Number.isFinite(altRaw) ? altRaw : 0;
        const gsKnots = typeof ac.gs === 'number' && Number.isFinite(ac.gs) ? ac.gs : 0;
        const track = typeof ac.track === 'number' && Number.isFinite(ac.track) ? ac.track : 0;

        aircraft.push({
          hex: String(ac.hex || '').toLowerCase(),
          registration: String(ac.r || ac.reg || '').toUpperCase() || 'Onbekend',
          callsign: String(ac.flight || '').trim().toUpperCase(),
          name: info.name,
          role: info.role,
          lat,
          lon,
          altitudeMeters: Math.max(0, Math.round(altFt * 0.3048)),
          speedKmh: Math.max(0, Math.round(gsKnots * 1.852)),
          heading: Math.round(track),
          onGround,
          type: String(ac.t || ''),
        });
      }

      const payload = {
        fetchedAt: Date.now(),
        source: url.includes('adsb.lol') ? 'adsb.lol' : 'adsb.fi',
        aircraft,
      };
      adsbCache = { data: payload, expiresAt: Date.now() + ADSB_TTL_MS };
      return { status: 200, body: payload };
    } catch (err) {
      lastError = err instanceof Error ? err.message : lastError;
    }
  }

  if (adsbCache) {
    return {
      status: 200,
      body: { ...(adsbCache.data as Record<string, unknown>), stale: true },
    };
  }
  return {
    status: 502,
    body: { error: lastError, fetchedAt: Date.now(), aircraft: [] },
  };
  })().finally(() => {
    inFlightAdsb = null;
  });
  return inFlightAdsb;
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
  const allowedDisciplines = new Set(['BRANDWEER', 'AMBULANCE', 'POLITIE', 'KNRM', 'TRAUMAHELI']);
  const rawDisc = (disciplineRaw || 'BRANDWEER').toUpperCase();
  const discipline = allowedDisciplines.has(rawDisc) ? rawDisc : 'BRANDWEER';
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
