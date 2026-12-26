import type { ApiRequest, ApiResponse } from './_lib/http.js';
import { getQueryParam, handleMethodNotAllowed, sendJson } from './_lib/http.js';
import { requireAuth } from './_lib/auth.js';
import { fetchRevNearby, fetchRevSites, fetchRevZones } from './_lib/revApi.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    if (handleMethodNotAllowed(req, res)) return;
    const caller = await requireAuth(req, res);
    if (!caller) return;

    const action = (getQueryParam(req, 'action') || 'sites').trim().toLowerCase();

    if (action === 'sites') {
      const q = getQueryParam(req, 'q');
      if (q) {
        const result = await fetchRevSites({ q });
        sendJson(res, result.status, result.body, 'private, no-store');
        return;
      }
      const minLat = Number(getQueryParam(req, 'minLat'));
      const minLon = Number(getQueryParam(req, 'minLon'));
      const maxLat = Number(getQueryParam(req, 'maxLat'));
      const maxLon = Number(getQueryParam(req, 'maxLon'));
      const result = await fetchRevSites({ minLat, minLon, maxLat, maxLon });
      sendJson(res, result.status, result.body, 'private, no-store');
      return;
    }

    if (action === 'zones') {
      const siteId = getQueryParam(req, 'siteId');
      const result = await fetchRevZones(siteId);
      sendJson(res, result.status, result.body, 'private, no-store');
      return;
    }

    if (action === 'nearby') {
      const lat = Number(getQueryParam(req, 'lat'));
      const lon = Number(getQueryParam(req, 'lon'));
      const radiusM = Number(getQueryParam(req, 'radiusM') || '850');
      const result = await fetchRevNearby(lat, lon, radiusM);
      sendJson(res, result.status, result.body, 'private, no-store');
      return;
    }

    sendJson(res, 400, { error: 'Ongeldige REV-actie.' }, 'private, no-store');
  } catch (err) {
    console.error('REV handler error:', err instanceof Error ? err.message : 'unknown');
    sendJson(res, 502, { error: 'REV-gegevens tijdelijk niet beschikbaar.' }, 'private, no-store');
  }
}
