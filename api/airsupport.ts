import {
  ApiRequest,
  ApiResponse,
  fetchAirSupportAircraft,
  handleMethodNotAllowed,
  sendJson,
} from './_lib/pulseApi.js';
import { requireAuth } from './_lib/auth.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handleMethodNotAllowed(req, res)) return;
  const caller = await requireAuth(req, res);
  if (!caller) return;

  const result = await fetchAirSupportAircraft();
  sendJson(res, result.status, result.body, 'private, no-store');
}
