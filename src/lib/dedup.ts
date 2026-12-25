import { Incident } from '../types/pulse';
import { formatAlertTitle, isAirSupport, normalizeIncidentClassification } from './geo';

export const DEDUP_WINDOW_MS = 20 * 60_000;
export const HISTORY_MAX_AGE_MS = 48 * 60 * 60_000;
export const HISTORY_MAX_ITEMS = 1500;
export const FUTURE_TOLERANCE_MS = 15 * 60_000;

const STOPWORDS = new Set([
  'prio',
  'brandweer',
  'ambulance',
  'politie',
  'melding',
  'spoed',
  'met',
  'grootst',
  'mogelijke',
  'gepaste',
  'geen',
  'regio',
  'adres',
  'dienst',
  'inzet',
  'directe',
  'voor',
  'naar',
  'bij',
  'een',
  'het',
  'van',
  'aan',
  'op',
  'de',
  'en',
  'in',
  'te',
]);

function isKnownCity(city?: string): boolean {
  if (!city) return false;
  const c = city.trim().toLowerCase();
  return c.length >= 2 && c !== 'nederland' && c !== 'onbekend' && c !== 'unknown';
}

export function normalizeStreet(raw?: string): string {
  if (!raw) return '';
  let s = raw
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\b\d{1,5}[a-z]?(?:-\d{1,5}[a-z]?)?\s*$/i, '')
    .replace(/^(?:van\s+der|van\s+de|het|de)\s+/i, '')
    .replace(/[^a-zà-ÿ0-9\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length < 4) return '';
  return s;
}

export function hasHouseNumber(street?: string): boolean {
  if (!street) return false;
  return /\b\d{1,5}[a-z]?\b/i.test(street);
}

export function canonicalFingerprint(inc: Pick<Incident, 'title' | 'readableSummary' | 'rawMessage'>): string {
  const base = `${inc.title || ''} ${inc.rawMessage || inc.readableSummary || ''}`;
  return base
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

export function meaningfulWords(inc: Pick<Incident, 'title' | 'readableSummary' | 'rawMessage'>): Set<string> {
  const text = `${inc.title || ''} ${inc.readableSummary || ''} ${inc.rawMessage || ''}`
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\b\d{7}\b/g, ' ')
    .replace(/\b\d{2}-\d{3,4}\b/g, ' ')
    .replace(/[^a-zà-ÿ0-9\s]/gi, ' ');
  const out = new Set<string>();
  for (const tok of text.split(/\s+/)) {
    if (tok.length < 4) continue;
    if (/^\d+$/.test(tok)) continue;
    if (STOPWORDS.has(tok)) continue;
    out.add(tok);
  }
  return out;
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): { shared: number; jaccard: number } {
  if (a.size === 0 || b.size === 0) return { shared: 0, jaccard: 0 };
  let shared = 0;
  for (const w of a) {
    if (b.has(w)) shared += 1;
  }
  const union = a.size + b.size - shared;
  return { shared, jaccard: union > 0 ? shared / union : 0 };
}

function isDisciplineCompatible(a: string, b: string): boolean {
  const da = (a || '').toUpperCase();
  const db = (b || '').toUpperCase();
  const unkA = !da || da === 'OVERIG' || da === 'ONBEKEND';
  const unkB = !db || db === 'OVERIG' || db === 'ONBEKEND';
  if (unkA || unkB) return true;
  return da === db;
}

function uniqueStrings(arr: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of arr) {
    const clean = String(raw || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

function priorityRank(p: number): number {
  if (p === 1) return 3;
  if (p === 2) return 2;
  if (p === 3) return 1;
  return 0;
}

export function escalationRank(text?: string): number {
  const low = (text || '').toLowerCase();
  if (/\bgrip\s*[1-5r]?\b/.test(low)) return 4;
  if (/\bzeer\s+grote\s+brand\b/.test(low)) return 3;
  if (/\bgrote\s+brand\b/.test(low)) return 2;
  if (/\bmiddelbrand\b/.test(low)) return 1;
  return 0;
}

export function shouldMergeIncidents(
  a: Incident,
  b: Incident,
  cacheA?: { fp: string; words: Set<string>; streetNorm: string; air: boolean; caps: Set<string> },
  cacheB?: { fp: string; words: Set<string>; streetNorm: string; air: boolean; caps: Set<string> }
): boolean {
  const diffMs = Math.abs(a.incidentTimestampMillis - b.incidentTimestampMillis);
  if (diffMs > DEDUP_WINDOW_MS) return false;

  const airA = cacheA ? cacheA.air : isAirSupport(a);
  const airB = cacheB ? cacheB.air : isAirSupport(b);
  if (airA !== airB) return false;

  if (!isDisciplineCompatible(a.discipline, b.discipline)) return false;

  const fpA = cacheA ? cacheA.fp : canonicalFingerprint(a);
  const fpB = cacheB ? cacheB.fp : canonicalFingerprint(b);
  // 1. Exact canonical fingerprint (>= 12 chars)
  if (fpA.length >= 12 && fpA === fpB) return true;

  const cityKnownA = isKnownCity(a.city);
  const cityKnownB = isKnownCity(b.city);
  const sameCity =
    cityKnownA && cityKnownB && a.city.trim().toLowerCase() === b.city.trim().toLowerCase();

  // 2. Same known city + same normalized street (min 4 chars)
  if (sameCity) {
    const stA = cacheA ? cacheA.streetNorm : normalizeStreet(a.street);
    const stB = cacheB ? cacheB.streetNorm : normalizeStreet(b.street);
    if (stA.length >= 4 && stA === stB) return true;

    // 3. Same known city + same highway / road number
    const roadA = (a.road || '').trim().toUpperCase();
    const roadB = (b.road || '').trim().toUpperCase();
    if (roadA && roadB && roadA.split(/\s+/)[0] === roadB.split(/\s+/)[0]) {
      return true;
    }
  }

  const wordsA = cacheA ? cacheA.words : meaningfulWords(a);
  const wordsB = cacheB ? cacheB.words : meaningfulWords(b);
  const { shared, jaccard } = jaccardSimilarity(wordsA, wordsB);

  // 4. Shared capcode within 5 minutes + >= 1 shared meaningful word + Jaccard >= 0.35
  if (diffMs <= 5 * 60_000 && shared >= 1 && jaccard >= 0.35) {
    const capsA = cacheA ? cacheA.caps : new Set(a.capcodes || []);
    const capsB = cacheB ? cacheB.caps : new Set(b.capcodes || []);
    if (capsA.size > 0 && capsB.size > 0) {
      for (const c of capsA) {
        if (capsB.has(c)) return true;
      }
    }
  }

  // 5. Same known city + strong text overlap
  if (sameCity && (shared >= 3 || (shared >= 2 && jaccard >= 0.45))) {
    return true;
  }

  // 6. Fallback when city is missing on either source: within 10 min + >= 3 shared + Jaccard >= 0.65
  if ((!cityKnownA || !cityKnownB) && diffMs <= 10 * 60_000 && shared >= 3 && jaccard >= 0.65) {
    return true;
  }

  return false;
}

export function mergeTwoIncidents(base: Incident, incoming: Incident): Incident {
  const baseBetterPrio = priorityRank(base.priority) >= priorityRank(incoming.priority);
  const chooseExactCoords =
    base.exactLocation && typeof base.latitude === 'number' && typeof base.longitude === 'number'
      ? base
      : incoming.exactLocation &&
          typeof incoming.latitude === 'number' &&
          typeof incoming.longitude === 'number'
        ? incoming
        : null;

  let street = base.street || '';
  if (!street && incoming.street) {
    street = incoming.street;
  } else if (incoming.street && !hasHouseNumber(street) && hasHouseNumber(incoming.street)) {
    street = incoming.street;
  } else if (incoming.street && hasHouseNumber(street) === hasHouseNumber(incoming.street) && incoming.street.length > street.length) {
    street = incoming.street;
  }

  const city = isKnownCity(base.city) ? base.city : isKnownCity(incoming.city) ? incoming.city : '';
  const discKnownBase = base.discipline && base.discipline !== 'OVERIG';
  const discipline = discKnownBase ? base.discipline : incoming.discipline || base.discipline;
  const region =
    base.region && base.region !== 'Nederland'
      ? base.region
      : incoming.region && incoming.region !== 'Nederland'
        ? incoming.region
        : base.region || incoming.region || '';
  const province = base.province || incoming.province || '';
  const road = base.road || incoming.road || '';
  const postalCode = base.postalCode || incoming.postalCode || '';
  const municipality = base.municipality || incoming.municipality || '';
  const sourceUrl = base.sourceUrl || incoming.sourceUrl || '';

  const callSigns = uniqueStrings([...(base.callSigns || []), ...(incoming.callSigns || [])]);
  const capcodes = uniqueStrings([...(base.capcodes || []), ...(incoming.capcodes || [])]);
  const groupedRawMessages = uniqueStrings([
    ...(base.groupedRawMessages || [base.rawMessage]),
    ...(incoming.groupedRawMessages || [incoming.rawMessage]),
  ]);
  const sources = uniqueStrings([
    ...(base.sources || [base.sourceName]),
    ...(incoming.sources || [incoming.sourceName]),
  ]);

  const newest =
    incoming.incidentTimestampMillis > base.incidentTimestampMillis ? incoming : base;
  const baseEsc = escalationRank(`${base.title || ''} ${base.rawMessage || ''}`);
  const incEsc = escalationRank(`${incoming.title || ''} ${incoming.rawMessage || ''}`);
  const keepTitle =
    incEsc > baseEsc
      ? incoming.title || base.title
      : baseEsc > incEsc
        ? base.title || incoming.title
        : base.title && base.title.length >= incoming.title.length
          ? base.title
          : incoming.title || base.title;
  const keepSummary =
    base.readableSummary && base.readableSummary.length >= incoming.readableSummary.length
      ? base.readableSummary
      : incoming.readableSummary || base.readableSummary;

  return {
    ...base,
    title: keepTitle,
    readableSummary: keepSummary,
    rawMessage: base.rawMessage || incoming.rawMessage,
    discipline,
    priority: baseBetterPrio ? base.priority : incoming.priority,
    priorityCode: baseBetterPrio ? base.priorityCode : incoming.priorityCode,
    street,
    ...(postalCode ? { postalCode } : {}),
    city,
    ...(municipality ? { municipality } : {}),
    region,
    province,
    road,
    timeDisplay: newest.timeDisplay || base.timeDisplay,
    incidentTimestampMillis: Math.max(
      base.incidentTimestampMillis,
      incoming.incidentTimestampMillis
    ),
    ...(chooseExactCoords
      ? {
          latitude: chooseExactCoords.latitude,
          longitude: chooseExactCoords.longitude,
          exactLocation: true,
        }
      : {
          exactLocation: false,
        }),
    callSigns,
    capcodes,
    groupedRawMessages,
    sources,
    sourceName: sources.join(' + ') || base.sourceName,
    sourceUrl,
    ...(base.subLabel || incoming.subLabel
      ? { subLabel: base.subLabel || incoming.subLabel }
      : {}),
  };
}

export function deduplicateIncidents(items: Incident[]): Incident[] {
  if (items.length <= 1) return items;
  const sorted = [...items].sort(
    (a, b) => b.incidentTimestampMillis - a.incidentTimestampMillis
  );
  const clusters: Incident[] = [];
  const meta: Array<{
    fp: string;
    words: Set<string>;
    streetNorm: string;
    air: boolean;
    caps: Set<string>;
  }> = [];

  for (const inc of sorted) {
    const incMeta = {
      fp: canonicalFingerprint(inc),
      words: meaningfulWords(inc),
      streetNorm: normalizeStreet(inc.street),
      air: isAirSupport(inc),
      caps: new Set(inc.capcodes || []),
    };

    let matchedIdx = -1;
    // Exact incidentId match always merges (prevents duplicate React keys after timestamp updates)
    if (inc.incidentId) {
      for (let i = 0; i < clusters.length; i++) {
        if (clusters[i].incidentId === inc.incidentId) {
          matchedIdx = i;
          break;
        }
      }
    }
    if (matchedIdx < 0) {
      for (let i = 0; i < clusters.length; i++) {
        if (shouldMergeIncidents(clusters[i], inc, meta[i], incMeta)) {
          matchedIdx = i;
          break;
        }
      }
    }

    if (matchedIdx >= 0) {
      const merged = mergeTwoIncidents(clusters[matchedIdx], inc);
      clusters[matchedIdx] = merged;
      meta[matchedIdx] = {
        fp: canonicalFingerprint(merged),
        words: meaningfulWords(merged),
        streetNorm: normalizeStreet(merged.street),
        air: isAirSupport(merged),
        caps: new Set(merged.capcodes || []),
      };
    } else {
      clusters.push({
        ...inc,
        groupedRawMessages: uniqueStrings(inc.groupedRawMessages || [inc.rawMessage]),
        sources: uniqueStrings(inc.sources || [inc.sourceName]),
      });
      meta.push(incMeta);
    }
  }

  return clusters.sort((a, b) => b.incidentTimestampMillis - a.incidentTimestampMillis);
}

export function pruneAndMergeHistory(
  existing: Incident[],
  incoming: Incident[],
  nowMillis = Date.now()
): Incident[] {
  const minTime = nowMillis - HISTORY_MAX_AGE_MS;
  const maxTime = nowMillis + FUTURE_TOLERANCE_MS;
  const valid = [...existing, ...incoming]
    .filter(
      (item) =>
        item &&
        Number.isFinite(item.incidentTimestampMillis) &&
        item.incidentTimestampMillis >= minTime &&
        item.incidentTimestampMillis <= maxTime
    )
    .map((item) => {
      const normalized = normalizeIncidentClassification(item);
      const niceTitle = formatAlertTitle(normalized.title, normalized.street, normalized.city);
      return niceTitle && niceTitle !== normalized.title
        ? { ...normalized, title: niceTitle }
        : normalized;
    });
  return deduplicateIncidents(valid).slice(0, HISTORY_MAX_ITEMS);
}
