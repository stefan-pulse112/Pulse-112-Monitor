import {
  ApiRequest,
  ApiResponse,
  fetchRssSingle,
  getQueryParam,
  handleMethodNotAllowed,
  sendJson,
} from './_lib/pulseApi.js';
import { requireAuth } from './_lib/auth.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handleMethodNotAllowed(req, res)) return;
  const caller = await requireAuth(req, res);
  if (!caller) return;

  const source = (getQueryParam(req, 'source') || 'all').slice(0, 32);
  const result = await fetchRssSingle(source);
  sendJson(res, result.status, result.body, 'private, no-store');
}
