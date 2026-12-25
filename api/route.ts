import {
  ApiRequest,
  ApiResponse,
  fetchRoute,
  getQueryParam,
  handleMethodNotAllowed,
  sendJson,
} from './_lib/pulseApi.js';
import { requireAuth } from './_lib/auth.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handleMethodNotAllowed(req, res)) return;
  const caller = await requireAuth(req, res);
  if (!caller) return;

  const fromLat = Number(getQueryParam(req, 'fromLat'));
  const fromLon = Number(getQueryParam(req, 'fromLon'));
  const toLat = Number(getQueryParam(req, 'toLat'));
  const toLon = Number(getQueryParam(req, 'toLon'));
  const result = await fetchRoute(fromLat, fromLon, toLat, toLon);
  sendJson(res, result.status, result.body, 'private, no-store');
}
