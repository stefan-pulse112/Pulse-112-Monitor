import express, { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import {
  fetchAirSupportAircraft,
  fetchGeocode,
  fetchRoute,
  fetchRssCombined,
  fetchRssSingle,
  fetchStations,
} from './api/_lib/pulseApi.js';
import {
  getWebPushConfig,
  sendTestWebPush,
  subscribeWebPush,
  unsubscribeWebPush,
} from './api/_lib/webPush.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, timestamp: Date.now() });
  });

  app.get('/api/rss/combined', async (req: Request, res: Response) => {
    const result = await fetchRssCombined({
      city: String(req.query.city || ''),
      regions: String(req.query.regions || ''),
      disciplines: String(req.query.disciplines || ''),
    });
    res.status(result.status).json(result.body);
  });

  app.get('/api/push/config', (_req: Request, res: Response) => {
    const result = getWebPushConfig();
    res.status(result.status).json(result.body);
  });

  app.post('/api/push/subscribe', (req: Request, res: Response) => {
    const result = subscribeWebPush(req.body);
    res.status(result.status).json(result.body);
  });

  app.post('/api/push/unsubscribe', (req: Request, res: Response) => {
    const result = unsubscribeWebPush(req.body);
    res.status(result.status).json(result.body);
  });

  app.post('/api/push/test', async (req: Request, res: Response) => {
    const result = await sendTestWebPush(req.body);
    res.status(result.status).json(result.body);
  });

  app.get('/api/rss', async (req: Request, res: Response) => {
    const result = await fetchRssSingle(String(req.query.source || 'all'));
    res.status(result.status).json(result.body);
  });

  app.get('/api/geocode', async (req: Request, res: Response) => {
    const result = await fetchGeocode(String(req.query.q || ''));
    res.status(result.status).json(result.body);
  });

  app.get('/api/stations', async (req: Request, res: Response) => {
    const result = await fetchStations(
      Number(req.query.lat),
      Number(req.query.lon),
      String(req.query.discipline || 'BRANDWEER')
    );
    res.status(result.status).json(result.body);
  });

  app.get('/api/route', async (req: Request, res: Response) => {
    const result = await fetchRoute(
      Number(req.query.fromLat),
      Number(req.query.fromLon),
      Number(req.query.toLat),
      Number(req.query.toLon)
    );
    res.status(result.status).json(result.body);
  });

  app.get('/api/airsupport', async (_req: Request, res: Response) => {
    const result = await fetchAirSupportAircraft();
    res.status(result.status).json(result.body);
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Pulse 112 Monitor server draait op poort ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server start fout:', err);
  process.exit(1);
});
