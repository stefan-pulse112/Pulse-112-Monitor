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
  { id: 'll2', name: 'Lifeliner 2', shortLabel: 'LL2', location: 'Rotterdam', lat: 51.9569, lon: 4.4372, role: 'trauma' },
  { id: 'll3', name: 'Lifeliner 3', shortLabel: 'LL3', location: 'Volkel', lat: 51.6564, lon: 5.7086, role: 'trauma' },
  { id: 'll4', name: 'Lifeliner 4', shortLabel: 'LL4', location: 'Eelde', lat: 53.1197, lon: 6.5794, role: 'trauma' },
  { id: 'medic01', name: 'Medic 01', shortLabel: 'M01', location: 'Leeuwarden', lat: 53.2286, lon: 5.7606, role: 'medical' },
  { id: 'zulu', name: 'Politie Zulu', shortLabel: 'ZULU', location: 'Schiphol-Oost', lat: 52.3133, lon: 4.7916, role: 'police' },
];

const AIR_SUPPORT_REGEX =
  /\b(mmt|lifeliner|life-liner|traumaheli|medic\s?01|zulu|zxp|ph-px[a-z]|politieheli|luchtvaartpolitie|luchtsteun)\b/i;

export function isAirSupport(
  item: Pick<Incident, 'discipline' | 'title' | 'readableSummary' | 'rawMessage'>
): boolean {
  if (item.discipline === 'TRAUMAHELI') return true;
  const hay = `${item.title || ''} ${item.readableSummary || ''} ${item.rawMessage || ''}`;
  return AIR_SUPPORT_REGEX.test(hay);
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
