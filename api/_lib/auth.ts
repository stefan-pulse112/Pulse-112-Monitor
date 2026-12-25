import crypto from 'crypto';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import type { App as AdminApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import type { ApiResponse } from './pulseApi.js';
import { sendJson } from './pulseApi.js';

export const FIREBASE_PROJECT_ID = 'gen-lang-client-0235028277';
export const FIRESTORE_DATABASE_ID =
  'ai-studio-android-pulse112-d2d65003-049e-4b48-b400-14b3267dfec3';
export const PRIMARY_ADMIN_EMAIL = 'geerdsstefan5@gmail.com';

// Explicit allowlist of trusted upstream hosts for server-side fetches (SSRF protection)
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

let cachedAdminApp: AdminApp | null = null;
let hasServiceAccount = false;

function getAdminApp(): AdminApp {
  if (cachedAdminApp) return cachedAdminApp;
  const existing = getApps();
  if (existing.length > 0) {
    cachedAdminApp = existing[0];
    hasServiceAccount = Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim());
    return cachedAdminApp;
  }

  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as {
        project_id?: string;
        client_email?: string;
        private_key?: string;
      };
      if (parsed.client_email && parsed.private_key) {
        cachedAdminApp = initializeApp({
          credential: cert({
            projectId: parsed.project_id || FIREBASE_PROJECT_ID,
            clientEmail: parsed.client_email,
            privateKey: parsed.private_key.replace(/\\n/g, '\n'),
          }),
          projectId: parsed.project_id || FIREBASE_PROJECT_ID,
        });
        hasServiceAccount = true;
        return cachedAdminApp;
      }
    } catch {
      // Fall back to projectId-only verification without leaking secret details
    }
  }

  cachedAdminApp = initializeApp({ projectId: FIREBASE_PROJECT_ID });
  hasServiceAccount = false;
  return cachedAdminApp;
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

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

async function fetchFirestoreDocWithBearer(docPath: string, idToken: string): Promise<Record<string, unknown> | null> {
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents/${docPath}`;
  if (!isAllowedUpstreamUrl(url)) return null;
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
    if (!res.ok) return null;
    const json = (await res.json()) as { fields?: Record<string, { stringValue?: string; booleanValue?: boolean }> };
    if (!json.fields) return null;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(json.fields)) {
      if (v && typeof v === 'object') {
        if ('stringValue' in v) out[k] = v.stringValue;
        else if ('booleanValue' in v) out[k] = v.booleanValue;
      }
    }
    return out;
  } catch {
    return null;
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

  if (hasServiceAccount) {
    try {
      const db = getAdminFirestore(getAdminApp(), FIRESTORE_DATABASE_ID);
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
    } catch {
      // Fall back to caller-token REST lookup if Admin Firestore isn't permitted
    }
  }

  if (!hasActiveAccess) {
    if (emailVerified && lower) {
      const adminDoc = await fetchFirestoreDocWithBearer(`admin_directory/${sha256Hex(lower)}`, idToken);
      if (adminDoc) {
        isAdmin = true;
        hasActiveAccess = true;
      }
    }
    if (!hasActiveAccess) {
      const accDoc = await fetchFirestoreDocWithBearer(`beta_access/${uid}`, idToken);
      if (accDoc && accDoc.status === 'active') {
        hasActiveAccess = true;
      }
    }
  }

  if (accessCache.size > 500) {
    accessCache.clear();
  }
  accessCache.set(cacheKey, {
    isAdmin,
    hasActiveAccess,
    expiresAt: Date.now() + ACCESS_CACHE_TTL_MS,
  });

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
 * Verifies the Firebase ID token from Authorization: Bearer <token>
 * and checks active beta_access or admin privileges.
 */
export async function requireAuth(
  req: HeaderRequest,
  res: ApiResponse,
  opts?: { requireAdmin?: boolean }
): Promise<VerifiedCaller | null> {
  applyApiSecurityHeaders(res);

  const authHeader = getHeader(req, 'authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    sendJson(res, 401, { error: 'Inloggen vereist.' }, 'private, no-store');
    return null;
  }

  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096) {
    sendJson(res, 401, { error: 'Ongeldige sessietoken.' }, 'private, no-store');
    return null;
  }

  let decoded;
  try {
    const adminApp = getAdminApp();
    decoded = await getAuth(adminApp).verifyIdToken(idToken);
  } catch {
    sendJson(res, 401, { error: 'Sessie verlopen of ongeldig. Log opnieuw in.' }, 'private, no-store');
    return null;
  }

  const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
  const emailVerified = Boolean(decoded.email_verified);
  const { isPrimaryAdmin, isAdmin, hasActiveAccess } = await lookupRoleAndAccess(
    decoded.uid,
    email,
    emailVerified,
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
    uid: decoded.uid,
    email,
    emailVerified,
    isPrimaryAdmin,
    isAdmin,
    hasActiveAccess,
    idToken,
  };
}
