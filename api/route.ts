import {
  ApiRequest,
  ApiResponse,
  fetchRoute,
  getQueryParam,
  handleMethodNotAllowed,
  sendJson,
} from './_lib/pulseApi.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handleMethodNotAllowed(req, res)) return;
  const fromLat = Number(getQueryParam(req, 'fromLat'));
  const fromLon = Number(getQueryParam(req, 'fromLon'));
  const toLat = Number(getQueryParam(req, 'toLat'));
  const toLon = Number(getQueryParam(req, 'toLon'));
  const result = await fetchRoute(fromLat, fromLon, toLat, toLon);
  sendJson(
    res,
    result.status,
    result.body,
    result.status === 200 ? 'public, s-maxage=600, stale-while-revalidate=3600' : 'no-store'
  );
}
