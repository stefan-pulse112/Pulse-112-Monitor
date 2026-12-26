import type { ApiRequest, ApiResponse } from './_lib/http.js';
import { getQueryParam, handleMethodNotAllowed, sendJson } from './_lib/http.js';
import { fetchRoute } from './_lib/pulseApi.js';
import { requireAuth } from './_lib/auth.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    if (handleMethodNotAllowed(req, res)) return;
    const caller = await requireAuth(req, res);
    if (!caller) return;

    const fromLat = Number(getQueryParam(req, 'fromLat'));
    const fromLon = Number(getQueryParam(req, 'fromLon'));
    const toLat = Number(getQueryParam(req, 'toLat'));
    const toLon = Number(getQueryParam(req, 'toLon'));
    const result = await fetchRoute(fromLat, fromLon, toLat, toLon);
    sendJson(res, result.status, result.body, 'private, no-store');
  } catch (err) {
    console.error('Route handler error:', err instanceof Error ? err.message : 'unknown');
    sendJson(res, 502, { error: 'Routeberekening tijdelijk niet beschikbaar.' }, 'private, no-store');
  }
}
