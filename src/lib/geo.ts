import { Incident } from '../types/pulse';

export const NL_PROVINCES = [
  'Groningen',
  'Friesland',
  'Drenthe',
  'Overijssel',
  'Gelderland',
  'Flevoland',
  'Utrecht',
  'Noord-Holland',
  'Zuid-Holland',
  'Zeeland',
  'Noord-Brabant',
  'Limburg',
];

export const NL_REGIONS = [
  'Groningen',
  'Fryslân',
  'Drenthe',
  'IJsselland',
  'Twente',
  'Noord- en Oost-Gelderland',
  'Gelderland-Midden',
  'Gelderland-Zuid',
  'Flevoland',
  'Utrecht',
  'Noord-Holland Noord',
  'Kennemerland',
  'Amsterdam-Amstelland',
  'Zaanstreek-Waterland',
  'Gooi en Vechtstreek',
  'Haaglanden',
  'Hollands Midden',
  'Rotterdam-Rijnmond',
  'Zuid-Holland Zuid',
  'Zeeland',
  'Midden- en West-Brabant',
  'Brabant-Noord',
  'Brabant-Zuidoost',
  'Limburg-Noord',
  'Zuid-Limburg',
];

export interface AirSupportBase {
  id: string;
  name: string;
  shortLabel: string;
  location: string;
  lat: number;
  lon: number;
  role: 'trauma' | 'medical' | 'police';
}

export const AIR_SUPPORT_BASES: AirSupportBase[] = [
  { id: 'll1', name: 'Lifeliner 1', shortLabel: 'LL1', location: 'Amsterdam UMC', lat: 52.3340, lon: 4.8599, role: 'trauma' },
  { id: 'll2', name: 'Lifeliner 2', shortLabel: 'LL2', location: 'Rotterdam The Hague Airport', lat: 51.9569, lon: 4.4372, role: 'trauma' },
  { id: 'll3', name: 'Lifeliner 3', shortLabel: 'LL3', location: 'Volkel', lat: 51.6564, lon: 5.7086, role: 'trauma' },
  { id: 'll4', name: 'Lifeliner 4', shortLabel: 'LL4', location: 'Eelde', lat: 53.1197, lon: 6.5794, role: 'trauma' },
  { id: 'medic01', name: 'Medic 01', shortLabel: 'M01', location: 'Leeuwarden', lat: 53.2286, lon: 5.7606, role: 'medical' },
  { id: 'zulu', name: 'Politie Zulu', shortLabel: 'ZULU', location: 'Schiphol-Oost', lat: 52.3133, lon: 4.7916, role: 'police' },
];

export function getAircraftHomeBase(ac: { name?: string; callsign?: string; registration?: string; role?: string }): AirSupportBase {
  const hay = `${ac.name || ''} ${ac.callsign || ''} ${ac.registration || ''}`.toLowerCase();
  if (ac.role === 'police' || /\b(zulu|zxp|ph-px)/.test(hay)) {
    return AIR_SUPPORT_BASES[5];
  }
  if (/medic\s*0?1|ph-wadd|wadden/.test(hay)) {
    return AIR_SUPPORT_BASES[4];
  }
  if (/lifeliner\s*1|lifeln1|ph-hlp|ph-uln|ll1/.test(hay)) {
    return AIR_SUPPORT_BASES[0];
  }
  if (/lifeliner\s*2|lifeln2|ph-nlz|ph-emk|ll2/.test(hay)) {
    return AIR_SUPPORT_BASES[1];
  }
  if (/lifeliner\s*3|lifeln3|ph-hip|ph-mmt|ll3/.test(hay)) {
    return AIR_SUPPORT_BASES[2];
  }
  if (/lifeliner\s*4|lifeln4|ph-ela|ph-maa|ll4/.test(hay)) {
    return AIR_SUPPORT_BASES[3];
  }
  if (ac.role === 'medical') return AIR_SUPPORT_BASES[4];
  return AIR_SUPPORT_BASES[0];
}

const ZULU_RE =
  /\b(politie\s*zulu|zulu|zxp\s*\d*|ph-px[a-z]|politieheli(?:kopter)?|luchtvaartpolitie)\b/i;
const HELI_CALLSIGN_RE = /\b(13[-\s]?991|17[-\s]?992|08[-\s]?993|01[-\s]?994)\b/;
const MMT_AUTO_CALLSIGN_RE = /\b(13[-\s]?901|17[-\s]?902|17[-\s]?901|08[-\s]?903|01[-\s]?904)\b/;
const AIR_SUPPORT_GENERAL_RE =
  /\b(mmt|lifeliner|life-liner|traumaheli(?:kopter)?|medic\s?01|luchtsteun)\b/i;
const MMT_AUTO_EXPLICIT_RE =
  /\b(?:mmt\s*\(\s*auto\s*\)|lifeliner\s*\d?\s*\(\s*auto\s*\))|\b(?:mmt[\s-]*voertuig|mmt[\s-]*dienstauto|dienstauto|per\s+auto|met\s+de\s+auto|over\s+de\s+weg|grondgebonden|i\.?\s*p\.?\s*v\.?\s*(?:de\s+)?heli|geen\s+heli|heli(?:kopter)?\s+(?:niet\s+beschikbaar|gecancell?e?d|geannuleerd))\b/i;
const MMT_AUTO_PLAIN_RE = /\bmmt[\s-]+auto\b/i;
const INCIDENT_AUTO_FALSE_POSITIVE_RE =
  /\b(?:mmt[\s-]+)?auto\s+(?:te\s+water|in\s+(?:het\s+)?water|in\s+(?:de\s+)?sloot|op\s+(?:de\s+)?kop|over\s+de\s+kop|in\s+brand|tegen|aanrijding|botsing|fiets|bekneld|ongeval)\b|\baanrijding\s+auto[\s-]+fiets\b/i;

export type AirSupportKind = 'zulu' | 'heli' | 'mmt_auto' | 'none';

export function classifyAirSupport(
  item: Pick<Incident, 'discipline' | 'title' | 'readableSummary' | 'rawMessage'> & {
    subLabel?: string;
    callSigns?: string[];
  }
): { kind: AirSupportKind; label?: string } {
  const hay = [
    item.title || '',
    item.readableSummary || '',
    item.rawMessage || '',
    Array.isArray(item.callSigns) ? item.callSigns.join(' ') : '',
  ].join(' ');

  // 1. Politie Zulu always stays on Luchtsteun (even if MMT-auto is also mentioned)
  if (ZULU_RE.test(hay)) {
    return { kind: 'zulu', label: 'Politie Zulu' };
  }

  const hasHeliCallsign = HELI_CALLSIGN_RE.test(hay);
  const hasMmtAutoCallsign = MMT_AUTO_CALLSIGN_RE.test(hay);

  // 2. Explicit helicopter callsign wins over MMT-auto callsign
  if (hasHeliCallsign) {
    return { kind: 'heli' };
  }

  // 3. MMT-auto callsign without helicopter callsign
  if (hasMmtAutoCallsign) {
    return { kind: 'mmt_auto', label: 'MMT-auto' };
  }

  // 4. Explicit Dutch MMT-auto wording (guard against "MMT auto te water" etc.)
  const mentionsAir =
    item.discipline === 'TRAUMAHELI' ||
    item.subLabel === 'MMT-auto' ||
    AIR_SUPPORT_GENERAL_RE.test(hay);
  if (mentionsAir) {
    if (MMT_AUTO_EXPLICIT_RE.test(hay)) {
      return { kind: 'mmt_auto', label: 'MMT-auto' };
    }
    if (MMT_AUTO_PLAIN_RE.test(hay) && !INCIDENT_AUTO_FALSE_POSITIVE_RE.test(hay)) {
      return { kind: 'mmt_auto', label: 'MMT-auto' };
    }
    return { kind: 'heli' };
  }

  return { kind: 'none' };
}

export function isAirSupport(
  item: Pick<Incident, 'discipline' | 'title' | 'readableSummary' | 'rawMessage'> & {
    subLabel?: string;
    callSigns?: string[];
  }
): boolean {
  const { kind } = classifyAirSupport(item);
  return kind === 'zulu' || kind === 'heli';
}

export function normalizeIncidentClassification(inc: Incident): Incident {
  const { kind, label } = classifyAirSupport(inc);
  if (kind === 'mmt_auto') {
    return {
      ...inc,
      discipline: 'AMBULANCE',
      subLabel: 'MMT-auto',
    };
  }
  if (kind === 'zulu') {
    return {
      ...inc,
      discipline: 'TRAUMAHELI',
      subLabel: label || 'Politie Zulu',
    };
  }
  if (kind === 'heli') {
    return {
      ...inc,
      discipline: 'TRAUMAHELI',
      subLabel: inc.subLabel === 'MMT-auto' ? undefined : inc.subLabel,
    };
  }
  return inc;
}

const UPPERCASE_CODES = new Set([
  'a0', 'a1', 'a2', 'b1', 'b2', 'p1', 'p2', 'p3',
  'mmt', 'oms', 'pac', 'hv', 'brw', 'ambu', 'pol',
  'ovd', 'hofd', 'knrm', 'ts', 'rv', 'hw', 'al', 'db', 'wo', 'co',
  'ibgs', 'ags', 'sigma', 'vws', 'aed', 'cpr', 'rit', 'bon',
]);

const CAPITALIZED_KEYWORDS: Record<string, string> = {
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

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function capitalizeFirstChar(s: string): string {
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function formatAlertTitle(raw?: string, street?: string, city?: string): string {
  let text = (raw || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';

  // Uppercase unit codes like bzb-01, ovd-b, ts-12, etc.
  text = text.replace(/\b([a-z]{2,4})-(\d{2}|[bgpz])\b/gi, (_, p1: string, p2: string) =>
    `${p1.toUpperCase()}-${p2.toUpperCase()}`
  );

  // Uppercase Dutch highways (A1, A12, N201, etc.)
  text = text.replace(/\b([an])(\d{1,3})\b/gi, (_, p1: string, p2: string) =>
    `${p1.toUpperCase()}${p2}`
  );

  // Uppercase known P2000 codes and capitalize known Dutch keywords
  text = text.replace(/\b([a-zA-ZÀ-ÿ0-9]+)\b/g, (word) => {
    const lower = word.toLowerCase();
    if (UPPERCASE_CODES.has(lower)) return word.toUpperCase();
    if (CAPITALIZED_KEYWORDS[lower]) return CAPITALIZED_KEYWORDS[lower];
    return word;
  });

  // Capitalize known street and city names when they appear in the title
  const places = [street, city]
    .map((p) => (p || '').trim())
    .filter((p) => p.length >= 2 && p.toLowerCase() !== 'nederland' && p.toLowerCase() !== 'onbekend');
  for (const place of places) {
    const nice = capitalizeFirstChar(place);
    const re = new RegExp(`(^|[\\s(\\[,:;\\-—·/])${escapeRegExp(place)}(?=$|[\\s)\\],:;\\-—·/])`, 'gi');
    text = text.replace(re, (_, prefix: string) => `${prefix}${nice}`);
  }

  // Capitalize start of title and first letter after (, [, :, -, ·, —
  text = text.replace(/(^|[\(\[:\-·—]\s*)([a-zà-ÿ])/g, (_, prefix: string, ch: string) =>
    `${prefix}${ch.toUpperCase()}`
  );

  return text;
}

type AddressFields = Pick<
  Incident,
  'street' | 'city' | 'road' | 'region' | 'exactLocation' | 'latitude' | 'longitude'
> & { postalCode?: string; municipality?: string };

function isRealPlaceName(val: string | undefined): boolean {
  if (!val) return false;
  const lower = val.trim().toLowerCase();
  return lower.length >= 2 && lower !== 'nederland' && lower !== 'onbekend' && lower !== 'unknown';
}

export function hasKnownAddress(item: AddressFields): boolean {
  if (item.exactLocation && typeof item.latitude === 'number' && typeof item.longitude === 'number') {
    return true;
  }
  if (item.street && item.street.trim().length >= 2) return true;
  if (isRealPlaceName(item.city)) return true;
  if (item.road && item.road.trim().length >= 2) return true;
  return false;
}

export function displayAddress(item: AddressFields): string {
  if (!hasKnownAddress(item)) return 'Adres onbekend';
  const parts: string[] = [];
  if (item.street?.trim()) parts.push(item.street.trim());
  const pcCity = [item.postalCode?.trim(), isRealPlaceName(item.city) ? item.city.trim() : '']
    .filter(Boolean)
    .join(' ');
  if (pcCity) parts.push(pcCity);
  if (item.road?.trim()) parts.push(item.road.trim());
  if (isRealPlaceName(item.municipality) && item.municipality?.toLowerCase() !== item.city?.toLowerCase()) {
    parts.push(`gem. ${item.municipality!.trim()}`);
  }
  if (isRealPlaceName(item.region) && item.region?.toLowerCase() !== item.city?.toLowerCase()) {
    parts.push(item.region.trim());
  }
  if (parts.length === 0 && item.exactLocation && item.latitude !== undefined && item.longitude !== undefined) {
    return `${item.latitude.toFixed(4)}, ${item.longitude.toFixed(4)}`;
  }
  return parts.length > 0 ? parts.join(' · ') : 'Adres onbekend';
}

export function getSecondarySummary(title?: string, readableSummary?: string): string {
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  const cleanSummary = (readableSummary || '').trim();
  if (!cleanSummary) return '';
  if (norm(cleanSummary) === norm(title || '')) return '';
  return cleanSummary;
}

// Dutch city centroids for instant map placement when RSS lacks exact GPS coordinates
const CITY_COORDS: Record<string, [number, number]> = {
  amsterdam: [52.3676, 4.9041],
  rotterdam: [51.9244, 4.4777],
  'den haag': [52.0705, 4.3007],
  's-gravenhage': [52.0705, 4.3007],
  utrecht: [52.0907, 5.1214],
  eindhoven: [51.4416, 5.4697],
  tilburg: [51.5555, 5.0913],
  groningen: [53.2194, 6.5665],
  almere: [52.3508, 5.2647],
  breda: [51.5719, 4.7683],
  nijmegen: [51.8126, 5.8372],
  enschede: [52.2215, 6.8937],
  haarlem: [52.3874, 4.6462],
  arnhem: [51.9851, 5.8987],
  amersfoort: [52.1561, 5.3878],
  zaandam: [52.442, 4.8292],
  apeldoorn: [52.2112, 5.9699],
  's-hertogenbosch': [51.6978, 5.3037],
  'den bosch': [51.6978, 5.3037],
  hoofddorp: [52.3025, 4.6889],
  maastricht: [50.8514, 5.691],
  leiden: [52.1601, 4.497],
  dordrecht: [51.8133, 4.6901],
  zoetermeer: [52.0575, 4.4932],
  zwolle: [52.5168, 6.083],
  deventer: [52.255, 6.1639],
  delft: [52.0116, 4.3571],
  alkmaar: [52.6324, 4.7534],
  heerlen: [50.8882, 5.9795],
  venlo: [51.3704, 6.1724],
  leeuwarden: [53.2012, 5.7999],
  hilversum: [52.2292, 5.1669],
  hengelo: [52.2661, 6.7931],
  almelo: [52.3567, 6.6625],
  roosendaal: [51.5308, 4.4653],
  helmond: [51.4793, 5.657],
  oss: [51.7649, 5.518],
  schiedam: [51.9192, 4.3889],
  vlaardingen: [51.9125, 4.3419],
  spijkenisse: [51.845, 4.3292],
  gouda: [52.0115, 4.7105],
  'alphen aan den rijn': [52.1292, 4.6555],
  hoorn: [52.6424, 5.0597],
  purmerend: [52.505, 4.9597],
  ede: [52.0402, 5.6649],
  emmen: [52.7858, 6.8976],
  assen: [52.9925, 6.5649],
  lelystad: [52.5185, 5.4714],
  middelburg: [51.4988, 3.611],
  vlissingen: [51.4425, 3.5736],
  goes: [51.5046, 3.8911],
  roermond: [51.1942, 5.9875],
  sittard: [50.9983, 5.8694],
  weert: [51.2517, 5.7069],
  doetinchem: [51.965, 6.2889],
  zutphen: [52.1383, 6.2016],
  harderwijk: [52.3417, 5.6206],
  zeist: [52.0906, 5.2333],
  nieuwegein: [52.0289, 5.0803],
  veenendaal: [52.0286, 5.5589],
  denhelder: [52.9563, 4.7608],
  'den helder': [52.9563, 4.7608],
  ijmuiden: [52.4608, 4.6194],
  katwijk: [52.2039, 4.4036],
  scheveningen: [52.1045, 4.2747],
  amstelveen: [52.3008, 4.8639],
  bussum: [52.2733, 5.1611],
  barendrecht: [51.8569, 4.5342],
  ridderkerk: [51.8725, 4.6022],
  drachten: [53.1125, 6.0989],
  sneek: [53.0329, 5.6589],
  heerenveen: [52.9598, 5.9255],
  hoogeveen: [52.7225, 6.4767],
  meppel: [52.6958, 6.1944],
  kampen: [52.5553, 5.9106],
  'bergen op zoom': [51.4946, 4.287],
  oosterhout: [51.6442, 4.8597],
  waalwijk: [51.6828, 5.0706],
  veldhoven: [51.4203, 5.405],
  beverwijk: [52.4828, 4.6572],
  zandvoort: [52.3746, 4.5335],
  texel: [53.0544, 4.7977],
  'hoek van holland': [51.9775, 4.1333],
  noordwijk: [52.2439, 4.4426],
  capelle: [51.9292, 4.578],
  rijswijk: [52.036, 4.325],
  woerden: [52.0858, 4.8833],
  soest: [52.1733, 5.2917],
  wageningen: [51.9692, 5.6654],
  tiel: [51.8869, 5.4292],
  terneuzen: [51.3358, 3.8276],
  kerkrade: [50.8658, 6.0622],
  luttelgeest: [52.7475, 5.8442],
  volkel: [51.6564, 5.7086],
  eelde: [53.1197, 6.5794],
  hasselt: [52.5919, 6.0914],
  genemuiden: [52.6231, 6.0406],
  zwartsluis: [52.6417, 6.0717],
  zwartewaterland: [52.615, 6.068],
  staphorst: [52.6431, 6.2108],
  dalfsen: [52.5097, 6.2564],
  ijsselmuiden: [52.5653, 5.9189],
  'sprang-capelle': [51.6736, 5.0169],
  heusden: [51.7347, 5.1375],
  kaatsheuvel: [51.6556, 5.0358],
  'loon op zand': [51.6283, 5.075],
  raalte: [52.3853, 6.2756],
  hardenberg: [52.5758, 6.6194],
  ommen: [52.5214, 6.425],
  steenwijk: [52.7875, 6.1194],
  steenwijkerland: [52.7875, 6.1194],
};

const REGION_COORDS: Record<string, [number, number]> = {
  Groningen: [53.2194, 6.5665],
  'Fryslân': [53.15, 5.75],
  Drenthe: [52.86, 6.62],
  IJsselland: [52.48, 6.12],
  Twente: [52.27, 6.76],
  'Noord- en Oost-Gelderland': [52.16, 5.95],
  'Gelderland-Midden': [51.99, 5.98],
  'Gelderland-Zuid': [51.83, 5.65],
  Flevoland: [52.48, 5.45],
  Utrecht: [52.09, 5.15],
  'Noord-Holland Noord': [52.68, 4.82],
  Kennemerland: [52.4, 4.65],
  'Amsterdam-Amstelland': [52.36, 4.9],
  'Zaanstreek-Waterland': [52.47, 4.9],
  'Gooi en Vechtstreek': [52.24, 5.17],
  Haaglanden: [52.06, 4.32],
  'Hollands Midden': [52.12, 4.62],
  'Rotterdam-Rijnmond': [51.92, 4.46],
  'Zuid-Holland Zuid': [51.82, 4.72],
  Zeeland: [51.48, 3.72],
  'Midden- en West-Brabant': [51.55, 4.55],
  'Brabant-Noord': [51.67, 5.32],
  'Brabant-Zuidoost': [51.45, 5.52],
  'Limburg-Noord': [51.28, 6.02],
  'Zuid-Limburg': [50.89, 5.84],
};

function deterministicJitter(seed: string): [number, number] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const latOff = (((h & 0xff) / 255) - 0.5) * 0.018;
  const lonOff = ((((h >> 8) & 0xff) / 255) - 0.5) * 0.024;
  return [latOff, lonOff];
}

export function resolveApproxCoords(incident: Incident): [number, number] | null {
  if (
    typeof incident.latitude === 'number' &&
    Number.isFinite(incident.latitude) &&
    typeof incident.longitude === 'number' &&
    Number.isFinite(incident.longitude)
  ) {
    return [incident.latitude, incident.longitude];
  }
  const cityKey = (incident.city || '').toLowerCase().trim();
  const [jLat, jLon] = deterministicJitter(incident.incidentId || 'pulse112');
  if (cityKey && CITY_COORDS[cityKey]) {
    const [la, lo] = CITY_COORDS[cityKey];
    return [la + jLat, lo + jLon];
  }
  const hay = `${cityKey} ${(incident.title || '').toLowerCase()} ${(incident.readableSummary || '').toLowerCase()}`;
  const foundKey = Object.keys(CITY_COORDS).find((k) => hay.includes(k));
  if (foundKey) {
    const [la, lo] = CITY_COORDS[foundKey];
    return [la + jLat, lo + jLon];
  }
  if (incident.region && REGION_COORDS[incident.region]) {
    const [la, lo] = REGION_COORDS[incident.region];
    return [la + jLat * 2, lo + jLon * 2];
  }
  return null;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function buildGoogleMapsUrl(
  incident: AddressFields & { title?: string; readableSummary?: string }
): string {
  if (!hasKnownAddress(incident)) return '';
  if (incident.exactLocation && typeof incident.latitude === 'number' && typeof incident.longitude === 'number') {
    return `https://www.google.com/maps/search/?api=1&query=${incident.latitude},${incident.longitude}`;
  }
  const query = [incident.street, incident.postalCode, isRealPlaceName(incident.city) ? incident.city : '', incident.road, 'Nederland']
    .filter(Boolean)
    .join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query || incident.title || '')}`;
}

export async function sha256HexClient(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
