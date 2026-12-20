import {
  ApiRequest,
  ApiResponse,
  fetchRssSingle,
  getQueryParam,
  handleMethodNotAllowed,
  sendJson,
} from './_lib/pulseApi.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handleMethodNotAllowed(req, res)) return;
  const source = getQueryParam(req, 'source') || 'all';
  const result = await fetchRssSingle(source);
  sendJson(
    res,
    result.status,
    result.body,
    result.status === 200 ? 'public, s-maxage=15, stale-while-revalidate=30' : 'no-store'
  );
}
