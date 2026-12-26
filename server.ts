import express, { NextFunction, Request, Response } from 'express';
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
import { requireAuth } from './api/_lib/auth.js';
import { fetchRevNearby, fetchRevSites, fetchRevZones } from './api/_lib/revApi.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://apis.google.com https://www.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https://service.pdok.nl https://server.arcgisonline.com https://*.tile.openstreetmap.org https://rev-portaal.nl https://*.googleusercontent.com",
  "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://rev-portaal.nl",
  "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com",
  "object-src 'none'",
  "base-uri 'self'",
].join('; ');

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  // Baseline security headers on all responses (X-Frame-Options: DENY scoped to /api so preview iframe stays intact)
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Content-Security-Policy', CSP_HEADER);
    if (req.path.startsWith('/api/')) {
      res.setHeader('X-Frame-Options', 'DENY');
    }
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, timestamp: Date.now() });
  });

  const asyncRoute =
    (fn: (req: Request, res: Response) => Promise<void>) =>
    (req: Request, res: Response) => {
      void fn(req, res).catch((err) => {
        console.error('API route error:', req.path, err instanceof Error ? err.message : 'unknown');
        if (!res.headersSent) {
          res.status(502).json({ error: 'Serverfout bij ophalen van gegevens. Probeer het opnieuw.' });
        }
      });
    };

  app.get('/api/rss/combined', asyncRoute(async (req: Request, res: Response) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    const result = await fetchRssCombined({
      city: String(req.query.city || '').slice(0, 200),
      regions: String(req.query.regions || '').slice(0, 200),
      disciplines: String(req.query.disciplines || '').slice(0, 120),
    });
    res.status(result.status).json(result.body);
  }));

  app.get('/api/push/config', asyncRoute(async (req: Request, res: Response) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    const result = getWebPushConfig(caller.uid);
    res.status(result.status).json(result.body);
  }));

  app.post('/api/push/subscribe', asyncRoute(async (req: Request, res: Response) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    const result = subscribeWebPush(req.body, caller.uid);
    res.status(result.status).json(result.body);
  }));

  app.post('/api/push/unsubscribe', asyncRoute(async (req: Request, res: Response) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    const result = unsubscribeWebPush(req.body, caller.uid);
    res.status(result.status).json(result.body);
  }));

  app.post('/api/push/test', asyncRoute(async (req: Request, res: Response) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    const result = await sendTestWebPush(req.body, caller.uid);
    res.status(result.status).json(result.body);
  }));

  app.get('/api/rss', asyncRoute(async (req: Request, res: Response) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    const result = await fetchRssSingle(String(req.query.source || 'all').slice(0, 32));
    res.status(result.status).json(result.body);
  }));

  app.get('/api/geocode', asyncRoute(async (req: Request, res: Response) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    const result = await fetchGeocode(String(req.query.q || '').slice(0, 160));
    res.status(result.status).json(result.body);
  }));

  app.get('/api/stations', asyncRoute(async (req: Request, res: Response) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    const result = await fetchStations(
      Number(req.query.lat),
      Number(req.query.lon),
      String(req.query.discipline || 'BRANDWEER').slice(0, 32)
    );
    res.status(result.status).json(result.body);
  }));

  app.get('/api/route', asyncRoute(async (req: Request, res: Response) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    const result = await fetchRoute(
      Number(req.query.fromLat),
      Number(req.query.fromLon),
      Number(req.query.toLat),
      Number(req.query.toLon)
    );
    res.status(result.status).json(result.body);
  }));

  app.get('/api/airsupport', asyncRoute(async (req: Request, res: Response) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    const result = await fetchAirSupportAircraft();
    res.status(result.status).json(result.body);
  }));

  app.get('/api/rev', asyncRoute(async (req: Request, res: Response) => {
    const caller = await requireAuth(req, res);
    if (!caller) return;
    const action = String(req.query.action || 'sites').trim().toLowerCase();
    if (action === 'sites') {
      const q = String(req.query.q || '').slice(0, 80);
      const result = q
        ? await fetchRevSites({ q })
        : await fetchRevSites({
            minLat: Number(req.query.minLat),
            minLon: Number(req.query.minLon),
            maxLat: Number(req.query.maxLat),
            maxLon: Number(req.query.maxLon),
          });
      res.status(result.status).json(result.body);
      return;
    }
    if (action === 'zones') {
      const result = await fetchRevZones(String(req.query.siteId || '').slice(0, 120));
      res.status(result.status).json(result.body);
      return;
    }
    if (action === 'nearby') {
      const result = await fetchRevNearby(
        Number(req.query.lat),
        Number(req.query.lon),
        Number(req.query.radiusM || '850')
      );
      res.status(result.status).json(result.body);
      return;
    }
    res.status(400).json({ error: 'Ongeldige REV-actie.' });
  }));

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

startServer().catch(() => {
  console.error('Server kon niet starten.');
  process.exit(1);
});
