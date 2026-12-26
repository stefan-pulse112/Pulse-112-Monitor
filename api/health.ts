export default function handler(
  req: { method?: string },
  res: {
    statusCode: number;
    setHeader(name: string, value: string): unknown;
    end(chunk?: string): unknown;
  }
) {
  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.statusCode = 405;
    res.end(JSON.stringify({ error: 'Alleen GET-verzoeken zijn toegestaan.' }));
    return;
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.statusCode = 200;
  res.end(JSON.stringify({ ok: true, timestamp: Date.now() }));
}
