import {
  ApiRequest,
  ApiResponse,
  fetchRssCombined,
  getQueryParam,
  handleMethodNotAllowed,
  sendJson,
} from '../_lib/pulseApi.js';
import { requireAuth } from '../_lib/auth.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handleMethodNotAllowed(req, res)) return;
  const caller = await requireAuth(req, res);
  if (!caller) return;

  const city = getQueryParam(req, 'city').slice(0, 200);
  const regions = getQueryParam(req, 'regions').slice(0, 200);
  const disciplines = getQueryParam(req, 'disciplines').slice(0, 120);
  const result = await fetchRssCombined({ city, regions, disciplines });
  sendJson(res, result.status, result.body, 'private, no-store');
}
