import {
  ApiRequest,
  ApiResponse,
  fetchRssCombined,
  handleMethodNotAllowed,
  sendJson,
} from '../_lib/pulseApi.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handleMethodNotAllowed(req, res)) return;
  const result = await fetchRssCombined();
  sendJson(
    res,
    result.status,
    result.body,
    result.status === 200 ? 'public, s-maxage=15, stale-while-revalidate=30' : 'no-store'
  );
}
