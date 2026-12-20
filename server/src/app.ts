import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './env.js';
import { HttpError } from './errors.js';
import { authRouter } from './routes/auth.js';
import { destinationsRouter } from './routes/destinations.js';
import { fleetRouter } from './routes/fleet.js';
import { routesRouter } from './routes/routes.js';
import { tripsRouter } from './routes/trips.js';
import { salesRouter } from './routes/sales.js';
import { dispatchRouter } from './routes/dispatch.js';
import { gpsRouter } from './routes/gps.js';
import { cargoRouter } from './routes/cargo.js';
import { dashboardRouter } from './routes/dashboard.js';
import { reportsRouter } from './routes/reports.js';
import { publicRouter } from './routes/public.js';
import { supportRouter } from './routes/support.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const PUBLIC_BASE = '/interprogrest';
export const ERP_BASE = `${PUBLIC_BASE}/erp`;

/** Locates the web workspace (public site + built ERP) from common run locations. */
function resolveWebRoot(): string {
  const candidates = [
    process.env.WEB_ROOT ? resolve(process.env.WEB_ROOT) : '',
    resolve(process.cwd(), '../web'),
    resolve(process.cwd(), 'web'),
    resolve(__dirname, '../../web'),
    resolve(__dirname, '../../../web'),
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(join(c, 'public-site', 'index.html')) || existsSync(join(c, 'dist', 'index.html'))) return c;
  }
  return candidates[1];
}

function buildApiRouter() {
  const api = express.Router();
  api.get('/health', (_req, res) => res.json({ ok: true, service: 'cruz-de-mayo-erp', time: new Date().toISOString() }));
  api.get('/integrations/status', (_req, res) =>
    res.json({
      sutranGps: { configured: Boolean(env.sutran.apiUrl && env.sutran.token) },
      mtcHre: { configured: Boolean(env.mtc.hreUrl && env.mtc.hreToken) },
      mtcManifest: { configured: Boolean(env.mtc.manifestUrl && env.mtc.manifestToken) },
      gpsIngest: { configured: Boolean(env.ingestApiKey) },
    }),
  );
  api.use(publicRouter);
  api.use(authRouter);
  // gpsRouter must be mounted before the fully protected routers: its device
  // ingestion endpoint authenticates with an API key, not a user token.
  api.use(gpsRouter);
  api.use(supportRouter);
  api.use(destinationsRouter);
  api.use(fleetRouter);
  api.use(routesRouter);
  api.use(tripsRouter);
  api.use(salesRouter);
  api.use(reportsRouter);
  api.use(dispatchRouter);
  api.use(cargoRouter);
  api.use(dashboardRouter);
  api.use((_req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));
  return api;
}

export function createApp() {
  const app = express();
  app.enable('trust proxy');
  app.disable('x-powered-by');
  app.use(
    cors({
      origin: env.corsOrigin === '*' ? 'http://localhost:3000' : env.corsOrigin?.split(',').map((s) => s.trim()) || 'http://localhost:3000',
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  // Security headers middleware
  app.use((_req, _res, next) => {
    _res.setHeader('X-Content-Type-Options', 'nosniff');
    _res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    _res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    _res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (process.env.NODE_ENV === 'production') {
      _res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.get('/health', (_req, res) => res.json({ ok: true, service: 'cruz-de-mayo-erp', time: new Date().toISOString() }));
  app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'cruz-de-mayo-erp', time: new Date().toISOString() }));
  app.get('/api/integrations/status', (_req, res) =>
    res.json({
      sutranGps: { configured: Boolean(env.sutran.apiUrl && env.sutran.token) },
      mtcHre: { configured: Boolean(env.mtc.hreUrl && env.mtc.hreToken) },
      mtcManifest: { configured: Boolean(env.mtc.manifestUrl && env.mtc.manifestToken) },
      gpsIngest: { configured: Boolean(env.ingestApiKey) },
    }),
  );

  // API available both at the legacy /api path and under /interprogrest/api.
  const api = buildApiRouter();
  app.use(`${PUBLIC_BASE}/api`, api);
  app.use('/api', api);

  // ---- Static frontends ----
  const webRoot = resolveWebRoot();
  const siteDir = join(webRoot, 'public-site');
  const erpDir = join(webRoot, 'dist');

  const sendFileSafe = (res: Response, file: string) => {
    res.sendFile(file, (err) => {
      if (err) res.status(404).send('Archivo no encontrado');
    });
  };

  app.get(/^\/interprogrest$/, (_req, res) => res.redirect(302, `${PUBLIC_BASE}/`));

  // ERP admin app under /interprogrest/erp/ (registered before the public site fallback).
  if (existsSync(join(erpDir, 'index.html'))) {
    app.use(ERP_BASE, express.static(erpDir, { index: 'index.html' }));
    app.get(`${ERP_BASE}/*`, (_req, res) => sendFileSafe(res, join(erpDir, 'index.html')));
  } else {
    app.get(ERP_BASE, (_req, res) =>
      res
        .status(200)
        .type('html')
        .send('<p>El panel ERP no esta compilado. Ejecute <code>npm run build</code> o use el servidor de desarrollo Vite en <code>http://127.0.0.1:5173/interprogrest/erp/</code>.</p>'),
    );
  }

  // Public website (design from cruz-de-mayo) served under /interprogrest/.
  if (existsSync(siteDir)) {
    app.use(PUBLIC_BASE, express.static(siteDir, { index: 'index.html' }));
    app.get(`${PUBLIC_BASE}/*`, (req, res, next) => {
      if (/\.[a-zA-Z0-9]+$/.test(req.path)) return next();
      return sendFileSafe(res, join(siteDir, 'index.html'));
    });
  }

  app.get('/', (_req, res) => res.redirect(302, `${PUBLIC_BASE}/`));

  app.use((_req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, code: err.code });
    if (err?.name === 'PrismaClientKnownRequestError') {
      if (err.code === 'P2025') return res.status(404).json({ error: 'Registro no encontrado' });
      if (err.code === 'P2002') return res.status(409).json({ error: 'Registro duplicado' });
    }
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON invalido' });
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Solicitud demasiado grande' });
    console.error('[error]', err);
    return res.status(500).json({ error: 'Error interno del servidor' });
  });

  return app;
}
