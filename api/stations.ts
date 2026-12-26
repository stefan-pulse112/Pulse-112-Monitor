import type { ApiRequest, ApiResponse } from './_lib/http.js';
import { getQueryParam, handleMethodNotAllowed, sendJson } from './_lib/http.js';
import { fetchStations } from './_lib/pulseApi.js';
import { requireAuth } from './_lib/auth.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    if (handleMethodNotAllowed(req, res)) return;
    const caller = await requireAuth(req, res);
    if (!caller) return;

    const lat = Number(getQueryParam(req, 'lat'));
    const lon = Number(getQueryParam(req, 'lon'));
    const discipline = (getQueryParam(req, 'discipline') || 'BRANDWEER').slice(0, 32);
    const result = await fetchStations(lat, lon, discipline);
    sendJson(res, result.status, result.body, 'private, no-store');
  } catch (err) {
    console.error('Stations handler error:', err instanceof Error ? err.message : 'unknown');
    sendJson(res, 502, { error: 'Kazernes/posten tijdelijk niet beschikbaar.' }, 'private, no-store');
  }
}
