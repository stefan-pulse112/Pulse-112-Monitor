import {
  ApiRequest,
  ApiResponse,
  fetchAirSupportAircraft,
  handleMethodNotAllowed,
  sendJson,
} from './_lib/pulseApi.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handleMethodNotAllowed(req, res)) return;
  const result = await fetchAirSupportAircraft();
  sendJson(
    res,
    result.status,
    result.body,
    result.status === 200 ? 'public, s-maxage=12, stale-while-revalidate=20' : 'no-store'
  );
}
