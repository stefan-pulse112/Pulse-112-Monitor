import {
  ApiRequest,
  ApiResponse,
  fetchGeocode,
  getQueryParam,
  handleMethodNotAllowed,
  sendJson,
} from './_lib/pulseApi.js';
import { requireAuth } from './_lib/auth.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handleMethodNotAllowed(req, res)) return;
  const caller = await requireAuth(req, res);
  if (!caller) return;

  const q = getQueryParam(req, 'q').slice(0, 160);
  const result = await fetchGeocode(q);
  sendJson(res, result.status, result.body, 'private, no-store');
}
