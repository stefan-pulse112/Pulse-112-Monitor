import type { ApiRequest, ApiResponse } from './_lib/http.js';
import { getQueryParam, handleMethodNotAllowed, sendJson } from './_lib/http.js';
import { fetchGeocode } from './_lib/pulseApi.js';
import { requireAuth } from './_lib/auth.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    if (handleMethodNotAllowed(req, res)) return;
    const caller = await requireAuth(req, res);
    if (!caller) return;

    const q = getQueryParam(req, 'q').slice(0, 160);
    const result = await fetchGeocode(q);
    sendJson(res, result.status, result.body, 'private, no-store');
  } catch (err) {
    console.error('Geocode handler error:', err instanceof Error ? err.message : 'unknown');
    sendJson(res, 502, { error: 'Locatie zoeken tijdelijk niet beschikbaar.' }, 'private, no-store');
  }
}
