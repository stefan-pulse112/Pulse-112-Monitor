import {
  ApiRequest,
  ApiResponse,
  sendJson,
} from '../_lib/pulseApi.js';
import {
  getWebPushConfig,
  sendTestWebPush,
  subscribeWebPush,
  unsubscribeWebPush,
} from '../_lib/webPush.js';

export default async function handler(
  req: ApiRequest & { body?: unknown },
  res: ApiResponse
) {
  const rawAction = req.query?.action;
  const action = typeof rawAction === 'string' ? rawAction : Array.isArray(rawAction) ? rawAction[0] : '';

  if (action === 'config' && (!req.method || req.method === 'GET')) {
    const out = getWebPushConfig();
    sendJson(res, out.status, out.body, 'no-store');
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    sendJson(res, 405, { error: 'Methode niet toegestaan.' });
    return;
  }

  if (action === 'subscribe') {
    const out = subscribeWebPush(req.body);
    sendJson(res, out.status, out.body, 'no-store');
    return;
  }
  if (action === 'unsubscribe') {
    const out = unsubscribeWebPush(req.body);
    sendJson(res, out.status, out.body, 'no-store');
    return;
  }
  if (action === 'test') {
    const out = await sendTestWebPush(req.body);
    sendJson(res, out.status, out.body, 'no-store');
    return;
  }

  sendJson(res, 404, { error: 'Onbekende Web Push-actie.' });
}
