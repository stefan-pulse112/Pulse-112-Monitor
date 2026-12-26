// Minimal cross-runtime HTTP interfaces compatible with both Express and Vercel Node Functions.
// Zero external dependencies and zero circular imports.

export interface ApiRequest {
  method?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface ApiResponse {
  statusCode: number;
  setHeader(name: string, value: string): unknown;
  end(chunk?: string): unknown;
  status?: (code: number) => ApiResponse;
  json?: (body: unknown) => unknown;
}

export const ALLOWED_UPSTREAM_HOSTS = new Set([
  'alarmeringen.nl',
  'sirenes.app',
  'api.adsb.lol',
  'opendata.adsb.fi',
  'nominatim.openstreetmap.org',
  'photon.komoot.io',
  'overpass-api.de',
  'router.project-osrm.org',
  'rev-portaal.nl',
  'firestore.googleapis.com',
  'www.googleapis.com',
]);

export function isAllowedUpstreamUrl(rawUrl: string): boolean {
  if (!rawUrl || rawUrl.length > 4096) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '[::1]' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return ALLOWED_UPSTREAM_HOSTS.has(host);
  } catch {
    return false;
  }
}

export function sanitizeHttpUrlServer(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || /[\s\u0000-\u001F\u007F]/.test(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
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
