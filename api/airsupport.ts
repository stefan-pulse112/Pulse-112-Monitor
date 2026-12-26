import type { ApiRequest, ApiResponse } from './_lib/http.js';
import { handleMethodNotAllowed, sendJson } from './_lib/http.js';
import { fetchAirSupportAircraft } from './_lib/pulseApi.js';
import { requireAuth } from './_lib/auth.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  try {
    if (handleMethodNotAllowed(req, res)) return;
    const caller = await requireAuth(req, res);
    if (!caller) return;

    const result = await fetchAirSupportAircraft();
    sendJson(res, result.status, result.body, 'private, no-store');
  } catch (err) {
    console.error('Airsupport handler error:', err instanceof Error ? err.message : 'unknown');
    sendJson(res, 502, { error: 'Luchtsteun-radar tijdelijk niet beschikbaar.' }, 'private, no-store');
  }
}
