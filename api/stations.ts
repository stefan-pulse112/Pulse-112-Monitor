import {
  ApiRequest,
  ApiResponse,
  fetchStations,
  getQueryParam,
  handleMethodNotAllowed,
  sendJson,
} from './_lib/pulseApi.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handleMethodNotAllowed(req, res)) return;
  const lat = Number(getQueryParam(req, 'lat'));
  const lon = Number(getQueryParam(req, 'lon'));
  const discipline = getQueryParam(req, 'discipline') || 'BRANDWEER';
  const result = await fetchStations(lat, lon, discipline);
  sendJson(
    res,
    result.status,
    result.body,
    result.status === 200 ? 'public, s-maxage=3600, stale-while-revalidate=86400' : 'no-store'
  );
}
