import {
  ApiRequest,
  ApiResponse,
  fetchRssCombined,
  getQueryParam,
  handleMethodNotAllowed,
  sendJson,
} from '../_lib/pulseApi.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handleMethodNotAllowed(req, res)) return;
  const city = getQueryParam(req, 'city');
  const regions = getQueryParam(req, 'regions');
  const disciplines = getQueryParam(req, 'disciplines');
  const result = await fetchRssCombined({ city, regions, disciplines });
  sendJson(
    res,
    result.status,
    result.body,
    result.status === 200 ? 'public, s-maxage=15, stale-while-revalidate=30' : 'no-store'
  );
}
