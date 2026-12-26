import type { ApiRequest, ApiResponse } from './_lib/http.js';
import { getQueryParam, handleMethodNotAllowed, sendJson } from './_lib/http.js';
import { fetchRssSingle } from './_lib/pulseApi.js';
import { requireAuth } from './_lib/auth.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    if (handleMethodNotAllowed(req, res)) return;
    const caller = await requireAuth(req, res);
    if (!caller) return;

    const source = (getQueryParam(req, 'source') || 'all').slice(0, 32);
    const result = await fetchRssSingle(source);
    sendJson(res, result.status, result.body, 'private, no-store');
  } catch (err) {
    console.error('RSS handler error:', err instanceof Error ? err.message : 'unknown');
    sendJson(res, 502, { error: 'Kan live P2000-feed tijdelijk niet ophalen.' }, 'private, no-store');
  }
}
