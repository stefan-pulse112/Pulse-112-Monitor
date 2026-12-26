import type { ApiRequest, ApiResponse } from '../_lib/http.js';
import { getQueryParam, handleMethodNotAllowed, sendJson } from '../_lib/http.js';
import { fetchRssCombined } from '../_lib/pulseApi.js';
import { requireAuth } from '../_lib/auth.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    if (handleMethodNotAllowed(req, res)) return;
    const caller = await requireAuth(req, res);
    if (!caller) return;

    const city = getQueryParam(req, 'city').slice(0, 200);
    const regions = getQueryParam(req, 'regions').slice(0, 200);
    const disciplines = getQueryParam(req, 'disciplines').slice(0, 120);
    const result = await fetchRssCombined({ city, regions, disciplines });
    sendJson(res, result.status, result.body, 'private, no-store');
  } catch (err) {
    console.error('RSS combined handler error:', err instanceof Error ? err.message : 'unknown');
    sendJson(res, 502, { error: 'Kan live P2000-feeds tijdelijk niet ophalen.' }, 'private, no-store');
  }
}
