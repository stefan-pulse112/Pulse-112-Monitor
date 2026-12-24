import { sendNotification, setVapidDetails } from 'web-push';
import type { PushSubscription } from 'web-push';

interface StoredPushSub {
  subscription: PushSubscription;
  createdAt: number;
  updatedAt: number;
}

const subscriptions = new Map<string, StoredPushSub>();

const ALLOWED_PUSH_HOST_SUFFIXES = [
  '.push.services.mozilla.com',
  '.push.apple.com',
  '.googleapis.com',
  '.windows.com',
  '.notify.windows.com',
  '.samsungosp.com',
  '.huawei.com',
];

function isValidPushEndpoint(raw: string): boolean {
  if (!raw || raw.length > 2048) return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    // Block loopback, private IP literals, and link-local hosts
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
    return ALLOWED_PUSH_HOST_SUFFIXES.some(
      (suffix) => host === suffix.slice(1) || host.endsWith(suffix)
    );
  } catch {
    return false;
  }
}

let vapidInitialized = false;
let vapidConfigured = false;
let cachedPublicKey: string | null = null;

function ensureVapid(): { configured: boolean; publicKey: string | null } {
  if (vapidInitialized) {
    return { configured: vapidConfigured, publicKey: cachedPublicKey };
  }
  vapidInitialized = true;
  const pub = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const priv = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = (process.env.VAPID_SUBJECT || 'mailto:beheer@pulse112.nl').trim();
  if (pub && priv) {
    try {
      setVapidDetails(subject, pub, priv);
      vapidConfigured = true;
      cachedPublicKey = pub;
    } catch {
      vapidConfigured = false;
      cachedPublicKey = null;
    }
  }
  return { configured: vapidConfigured, publicKey: cachedPublicKey };
}

export function getWebPushConfig(): { status: number; body: Record<string, unknown> } {
  const { configured, publicKey } = ensureVapid();
  return {
    status: 200,
    body: {
      configured,
      publicKey: configured ? publicKey : null,
      subscriberCount: subscriptions.size,
    },
  };
}

function parseSubscriptionInput(input: unknown): PushSubscription | null {
  if (!input || typeof input !== 'object') return null;
  const obj = input as Record<string, unknown>;
  const endpoint = typeof obj.endpoint === 'string' ? obj.endpoint.trim() : '';
  if (!isValidPushEndpoint(endpoint)) return null;
  const keys = obj.keys;
  if (!keys || typeof keys !== 'object') return null;
  const kObj = keys as Record<string, unknown>;
  const p256dh = typeof kObj.p256dh === 'string' ? kObj.p256dh.trim() : '';
  const auth = typeof kObj.auth === 'string' ? kObj.auth.trim() : '';
  if (p256dh.length < 16 || p256dh.length > 256) return null;
  if (auth.length < 8 || auth.length > 128) return null;
  return {
    endpoint,
    keys: { p256dh, auth },
  };
}

export function subscribeWebPush(body: unknown): { status: number; body: Record<string, unknown> } {
  const { configured } = ensureVapid();
  if (!configured) {
    return {
      status: 503,
      body: {
        error:
          'Server-side Web Push (VAPID) is nog niet geconfigureerd op de server. Stel VAPID_PUBLIC_KEY en VAPID_PRIVATE_KEY in via omgevingsvariabelen.',
      },
    };
  }
  const sub = parseSubscriptionInput(body);
  if (!sub) {
    return { status: 400, body: { error: 'Ongeldige Web Push-inschrijving.' } };
  }
  const now = Date.now();
  const prev = subscriptions.get(sub.endpoint);
  subscriptions.set(sub.endpoint, {
    subscription: sub,
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
  });
  return { status: 200, body: { ok: true, subscribed: true } };
}

export function unsubscribeWebPush(body: unknown): { status: number; body: Record<string, unknown> } {
  if (!body || typeof body !== 'object') {
    return { status: 400, body: { error: 'Endpoint ontbreekt.' } };
  }
  const endpoint =
    typeof (body as Record<string, unknown>).endpoint === 'string'
      ? String((body as Record<string, unknown>).endpoint).trim()
      : '';
  if (!endpoint) {
    return { status: 400, body: { error: 'Endpoint ontbreekt.' } };
  }
  subscriptions.delete(endpoint);
  return { status: 200, body: { ok: true, subscribed: false } };
}

export async function sendTestWebPush(
  body: unknown
): Promise<{ status: number; body: Record<string, unknown> }> {
  const { configured } = ensureVapid();
  if (!configured) {
    return {
      status: 503,
      body: {
        error:
          'Server-side Web Push (VAPID) is nog niet geconfigureerd op de server.',
      },
    };
  }
  const endpoint =
    body && typeof body === 'object' && typeof (body as Record<string, unknown>).endpoint === 'string'
      ? String((body as Record<string, unknown>).endpoint).trim()
      : '';
  const stored = endpoint ? subscriptions.get(endpoint) : undefined;
  if (!stored) {
    return { status: 404, body: { error: 'Geen actieve Web Push-inschrijving gevonden.' } };
  }
  try {
    await sendNotification(
      stored.subscription,
      JSON.stringify({
        title: 'Pulse 112 Monitor • Testmelding',
        body: 'Web Push werkt ook wanneer de app gesloten is.',
        tag: 'pulse112-test',
        url: '/',
      })
    );
    return { status: 200, body: { ok: true } };
  } catch (err) {
    const statusCode =
      err && typeof err === 'object' && 'statusCode' in err
        ? Number((err as { statusCode?: number }).statusCode)
        : 500;
    if (statusCode === 404 || statusCode === 410) {
      subscriptions.delete(endpoint);
    }
    return { status: 502, body: { error: 'Testmelding kon niet worden bezorgd.' } };
  }
}
