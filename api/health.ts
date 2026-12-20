import { ApiRequest, ApiResponse, handleMethodNotAllowed, sendJson } from './_lib/pulseApi.js';

export default function handler(req: ApiRequest, res: ApiResponse) {
  if (handleMethodNotAllowed(req, res)) return;
  sendJson(res, 200, { ok: true, timestamp: Date.now() }, 'no-store');
}
