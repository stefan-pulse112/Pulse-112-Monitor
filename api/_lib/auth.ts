import crypto from 'crypto';
import type { ApiResponse } from './http.js';
import {
  ALLOWED_UPSTREAM_HOSTS,
  isAllowedUpstreamUrl,
  sanitizeHttpUrlServer,
  sendJson,
} from './http.js';

export { ALLOWED_UPSTREAM_HOSTS, isAllowedUpstreamUrl, sanitizeHttpUrlServer };

export const FIREBASE_PROJECT_ID = 'gen-lang-client-0235028277';
export const FIRESTORE_DATABASE_ID =
  'ai-studio-android-pulse112-d2d65003-049e-4b48-b400-14b3267dfec3';
export const PRIMARY_ADMIN_EMAIL = 'geerdsstefan5@gmail.com';

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const EXPECTED_ISSUER = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;

interface HeaderRequest {
  headers?: Record<string, string | string[] | undefined>;
}

function getHeader(req: HeaderRequest, name: string): string {
  const headers = req.headers;
  if (!headers) return '';
  const target = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === target) {
      const val = headers[key];
      if (typeof val === 'string') return val;
      if (Array.isArray(val) && typeof val[0] === 'string') return val[0];
    }
  }
  return '';
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
    const json = Buffer.from(normalized + pad, 'base64').toString('utf8');
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

let cachedCerts: Record<string, string> | null = null;
let cachedCertsExpiresAt = 0;
let inFlightCerts: Promise<Record<string, string>> | null = null;

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  if (!forceRefresh && cachedCerts && cachedCertsExpiresAt > Date.now()) {
    return cachedCerts;
  }
  if (!forceRefresh && inFlightCerts) {
    return inFlightCerts;
  }

  const task = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(GOOGLE_CERTS_URL, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as Record<string, unknown>;
      const clean: Record<string, string> = {};
      for (const [kid, pem] of Object.entries(data)) {
        if (typeof pem === 'string' && pem.includes('BEGIN CERTIFICATE')) {
          clean[kid] = pem;
        }
      }
      if (Object.keys(clean).length === 0) {
        throw new Error('empty_certs');
      }
      const cc = res.headers.get('cache-control') || '';
      const maxAgeMatch = cc.match(/max-age=(\d+)/i);
      const maxAgeSec = maxAgeMatch
        ? Math.min(21_600, Math.max(300, Number(maxAgeMatch[1])))
        : 3_600;
      cachedCerts = clean;
      cachedCertsExpiresAt = Date.now() + maxAgeSec * 1000;
      return clean;
    } finally {
      clearTimeout(timer);
      inFlightCerts = null;
    }
  })();

  inFlightCerts = task;
  return task;
}

interface VerifiedJwtClaims {
  uid: string;
  email: string;
  emailVerified: boolean;
}

/**
 * Cryptographically verifies a Firebase Auth ID token using Node's built-in crypto
 * and Google's official x509 signing certificates (no firebase-admin cold-start crash).
 */
async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedJwtClaims> {
  const parts = idToken.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw Object.assign(new Error('Malformed JWT'), { code: 'auth/malformed-token' });
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson(headerB64);
  const payload = decodeBase64UrlJson(payloadB64);
  if (!header || !payload) {
    throw Object.assign(new Error('Invalid JWT JSON'), { code: 'auth/invalid-json' });
  }

  if (header.alg !== 'RS256') {
    throw Object.assign(new Error('Invalid alg'), { code: 'auth/invalid-alg' });
  }
  const kid = typeof header.kid === 'string' ? header.kid : '';
  if (!kid) {
    throw Object.assign(new Error('Missing kid'), { code: 'auth/missing-kid' });
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const skewSec = 60;
  const exp = typeof payload.exp === 'number' ? payload.exp : 0;
  const iat = typeof payload.iat === 'number' ? payload.iat : 0;
  const authTime = typeof payload.auth_time === 'number' ? payload.auth_time : 0;

  if (exp <= nowSec - skewSec) {
    throw Object.assign(new Error('Token expired'), { code: 'auth/id-token-expired' });
  }
  if (iat <= 0 || iat > nowSec + skewSec) {
    throw Object.assign(new Error('Invalid iat'), { code: 'auth/invalid-iat' });
  }
  if (authTime > 0 && authTime > nowSec + skewSec) {
    throw Object.assign(new Error('Invalid auth_time'), { code: 'auth/invalid-auth-time' });
  }
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw Object.assign(new Error('Invalid aud'), { code: 'auth/invalid-aud' });
  }
  if (payload.iss !== EXPECTED_ISSUER) {
    throw Object.assign(new Error('Invalid iss'), { code: 'auth/invalid-iss' });
  }
  const sub = typeof payload.sub === 'string' ? payload.sub : '';
  if (!sub || sub.length > 128) {
    throw Object.assign(new Error('Invalid sub'), { code: 'auth/invalid-sub' });
  }

  let certs = await fetchGooglePublicCerts(false);
  let certPem = certs[kid];
  if (!certPem) {
    certs = await fetchGooglePublicCerts(true);
    certPem = certs[kid];
  }
  if (!certPem) {
    throw Object.assign(new Error('Unknown kid'), { code: 'auth/unknown-kid' });
  }

  const sigNormalized = sigB64.replace(/-/g, '+').replace(/_/g, '/');
  const sigPad = sigNormalized.length % 4 === 0 ? '' : '='.repeat(4 - (sigNormalized.length % 4));
  const signature = Buffer.from(sigNormalized + sigPad, 'base64');

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const valid = verifier.verify(certPem, signature);
  if (!valid) {
    throw Object.assign(new Error('Invalid signature'), { code: 'auth/invalid-signature' });
  }

  return {
    uid: sub,
    email: typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '',
    emailVerified: Boolean(payload.email_verified),
  };
}

export interface VerifiedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  isPrimaryAdmin: boolean;
  isAdmin: boolean;
  hasActiveAccess: boolean;
  idToken: string;
}

const accessCache = new Map<
  string,
  { isAdmin: boolean; hasActiveAccess: boolean; expiresAt: number }
>();
const ACCESS_CACHE_TTL_MS = 45_000;

async function fetchFirestoreDocWithBearer(
  docPath: string,
  idToken: string
): Promise<{ ok: boolean; doc: Record<string, unknown> | null }> {
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents/${docPath}`;
  if (!isAllowedUpstreamUrl(url)) return { ok: false, doc: null };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${idToken}`,
        Accept: 'application/json',
      },
    });
    if (res.status === 404 || res.status === 403) return { ok: true, doc: null };
    if (!res.ok) return { ok: false, doc: null };
    const json = (await res.json()) as { fields?: Record<string, { stringValue?: string; booleanValue?: boolean }> };
    if (!json.fields) return { ok: true, doc: null };
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(json.fields)) {
      if (v && typeof v === 'object') {
        if ('stringValue' in v) out[k] = v.stringValue;
        else if ('booleanValue' in v) out[k] = v.booleanValue;
      }
    }
    return { ok: true, doc: out };
  } catch {
    return { ok: false, doc: null };
  } finally {
    clearTimeout(timer);
  }
}

async function lookupRoleAndAccess(
  uid: string,
  email: string,
  emailVerified: boolean,
  idToken: string
): Promise<{ isPrimaryAdmin: boolean; isAdmin: boolean; hasActiveAccess: boolean }> {
  const lower = email.trim().toLowerCase();
  const isPrimaryAdmin = Boolean(emailVerified && lower === PRIMARY_ADMIN_EMAIL.toLowerCase());
  if (isPrimaryAdmin) {
    return { isPrimaryAdmin: true, isAdmin: true, hasActiveAccess: true };
  }

  const cacheKey = `${uid}:${lower}`;
  const cached = accessCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { isPrimaryAdmin: false, isAdmin: cached.isAdmin, hasActiveAccess: cached.hasActiveAccess };
  }

  let isAdmin = false;
  let hasActiveAccess = false;
  let allLookupsClean = true;

  const rawServiceAccount = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawServiceAccount) {
    try {
      const [{ cert, getApps, initializeApp }, { getFirestore: getAdminFirestore }] =
        await Promise.all([
          import('firebase-admin/app'),
          import('firebase-admin/firestore'),
        ]);
      const parsed = JSON.parse(rawServiceAccount) as {
        project_id?: string;
        client_email?: string;
        private_key?: string;
      };
      if (parsed.client_email && parsed.private_key) {
        const existing = getApps();
        const app =
          existing.length > 0
            ? existing[0]
            : initializeApp({
                credential: cert({
                  projectId: parsed.project_id || FIREBASE_PROJECT_ID,
                  clientEmail: parsed.client_email,
                  privateKey: parsed.private_key.replace(/\\n/g, '\n'),
                }),
                projectId: parsed.project_id || FIREBASE_PROJECT_ID,
              });
        const db = getAdminFirestore(app, FIRESTORE_DATABASE_ID);
        if (emailVerified && lower) {
          const adminSnap = await db.doc(`admin_directory/${sha256Hex(lower)}`).get();
          if (adminSnap.exists) {
            isAdmin = true;
            hasActiveAccess = true;
          }
        }
        if (!hasActiveAccess) {
          const accSnap = await db.doc(`beta_access/${uid}`).get();
          if (accSnap.exists && accSnap.data()?.status === 'active') {
            hasActiveAccess = true;
          }
        }
      }
    } catch {
      allLookupsClean = false;
      // Fall back to caller-token REST lookup if Admin Firestore isn't available
    }
  }

  if (!hasActiveAccess) {
    if (emailVerified && lower) {
      const res = await fetchFirestoreDocWithBearer(`admin_directory/${sha256Hex(lower)}`, idToken);
      if (!res.ok) allLookupsClean = false;
      if (res.doc) {
        isAdmin = true;
        hasActiveAccess = true;
      }
    }
    if (!hasActiveAccess) {
      const res = await fetchFirestoreDocWithBearer(`beta_access/${uid}`, idToken);
      if (!res.ok) allLookupsClean = false;
      if (res.doc && res.doc.status === 'active') {
        hasActiveAccess = true;
      }
    }
  }

  if (hasActiveAccess || allLookupsClean) {
    if (accessCache.size > 500) {
      accessCache.clear();
    }
    accessCache.set(cacheKey, {
      isAdmin,
      hasActiveAccess,
      expiresAt: Date.now() + ACCESS_CACHE_TTL_MS,
    });
  }

  return { isPrimaryAdmin: false, isAdmin, hasActiveAccess };
}

/**
 * Sets strict same-origin headers (never wildcard CORS on authenticated endpoints).
 */
export function applyApiSecurityHeaders(res: ApiResponse): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Vary', 'Authorization');
}

/**
 * Verifies the Firebase ID token from Authorization: Bearer <token> (or X-Firebase-Id-Token fallback)
 * and checks active beta_access or admin privileges.
 */
export async function requireAuth(
  req: HeaderRequest,
  res: ApiResponse,
  opts?: { requireAdmin?: boolean }
): Promise<VerifiedCaller | null> {
  applyApiSecurityHeaders(res);

  const candidates: string[] = [];
  const authHeader = getHeader(req, 'authorization');
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    const t = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (t && t.length <= 4096) candidates.push(t);
  }
  const fallbackToken = getHeader(req, 'x-firebase-id-token').trim();
  if (fallbackToken && fallbackToken.length <= 4096 && !candidates.includes(fallbackToken)) {
    candidates.push(fallbackToken);
  }

  if (candidates.length === 0) {
    sendJson(res, 401, { error: 'Inloggen vereist.' }, 'private, no-store');
    return null;
  }

  let verified: VerifiedJwtClaims | null = null;
  let idToken = '';
  let lastErrCode = 'unknown';

  for (const candidate of candidates) {
    try {
      verified = await verifyFirebaseIdToken(candidate);
      idToken = candidate;
      break;
    } catch (err) {
      lastErrCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : 'verify_failed';
    }
  }

  if (!verified) {
    console.warn('Auth token verification failed:', lastErrCode);
    sendJson(res, 401, { error: 'Sessie verlopen of ongeldig. Log opnieuw in.' }, 'private, no-store');
    return null;
  }

  const { isPrimaryAdmin, isAdmin, hasActiveAccess } = await lookupRoleAndAccess(
    verified.uid,
    verified.email,
    verified.emailVerified,
    idToken
  );

  if (opts?.requireAdmin && !isAdmin) {
    sendJson(res, 403, { error: 'Beheerdersrechten vereist.' }, 'private, no-store');
    return null;
  }

  if (!hasActiveAccess) {
    sendJson(res, 403, { error: 'Actieve bètatoegang vereist.' }, 'private, no-store');
    return null;
  }

  return {
    uid: verified.uid,
    email: verified.email,
    emailVerified: verified.emailVerified,
    isPrimaryAdmin,
    isAdmin,
    hasActiveAccess,
    idToken,
  };
}
