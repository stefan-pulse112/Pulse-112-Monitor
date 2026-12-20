import {
  ApiRequest,
  ApiResponse,
  fetchGeocode,
  getQueryParam,
  handleMethodNotAllowed,
  sendJson,
} from './_lib/pulseApi.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handleMethodNotAllowed(req, res)) return;
  const q = getQueryParam(req, 'q');
  const result = await fetchGeocode(q);
  sendJson(
    res,
    result.status,
    result.body,
    result.status === 200 ? 'public, s-maxage=86400, stale-while-revalidate=604800' : 'no-store'
  );
}
