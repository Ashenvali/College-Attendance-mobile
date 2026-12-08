import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { ZodError } from 'zod';
import { pool } from './db/client';
import { authRouter } from './routes/auth.routes';
import { attendanceRouter } from './routes/attendance.routes';
import { dashboardRouter } from './routes/dashboard.routes';
import { noticesRouter } from './routes/notices.routes';
import { notificationsRouter } from './routes/notifications.routes';
import { resourcesRouter } from './routes/resources.routes';
import { marksRouter } from './routes/marks.routes';
import { smsRouter } from './routes/sms.routes';
import { adminRouter } from './routes/admin.routes';
import { smsWebhookRouter } from './routes/sms-webhook.routes';
import { fail } from './utils/http';
import { assertProductionJwtSecret } from './utils/jwt-secret';

if (process.env.NODE_ENV !== 'development' && process.env.NODE_ENV !== 'test') {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL must be configured.');
  assertProductionJwtSecret();
}

const app = express();
app.disable('x-powered-by');

if (process.env.TRUST_PROXY) app.set('trust proxy', /^\d+$/.test(process.env.TRUST_PROXY) ? Number(process.env.TRUST_PROXY) : process.env.TRUST_PROXY);

// Security headers via helmet. CSP is intentionally false because the app
// loads inline styles/scripts via Vite dev-mode in dev; in production the
// bundled web app is served statically and CSP can be tightened further.
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: false,
  xFrameOptions: { action: 'DENY' },
  referrerPolicy: { policy: 'no-referrer' },
  hsts: process.env.NODE_ENV === 'production' ? { maxAge: 31536000, includeSubDomains: true, preload: true } : false,
  permittedCrossDomainPolicies: { permittedPolicies: 'none' },
}));

const allowedOrigins = (process.env.WEB_ORIGIN ?? '').split(',').map((origin) => origin.trim()).filter(Boolean);
app.use(cors({ origin: allowedOrigins.length ? allowedOrigins : false, credentials: true }));

// Global body size limit to prevent large-payload abuse.
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: false, limit: '2mb' }));

// Rate limiting.
// 1) Global per-IP limiter for all API routes (stops abuse / DoS across endpoints).
app.use('/api', rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `global:ip:${req.ip ?? 'unknown'}`,
  message: { success: false, message: 'Too many requests. Slow down and try again later.' },
}));
// 2) Per-IP login limiter (stops password spraying across accounts).
app.use('/api/auth/login', rateLimit({
  windowMs: 15 * 60 * 1000, limit: 100,
  standardHeaders: 'draft-7', legacyHeaders: false,
  skipSuccessfulRequests: true, validate: { xForwardedForHeader: false },
  keyGenerator: (req) => `ip:${req.ip ?? 'unknown'}`,
}));
// 3) Per-IP+account login limiter (a victim cannot be locked out from other IPs).
app.use('/api/auth/login', rateLimit({
  windowMs: 15 * 60 * 1000, limit: 10,
  standardHeaders: 'draft-7', legacyHeaders: false,
  skipSuccessfulRequests: true, validate: { xForwardedForHeader: false },
  keyGenerator: (req) => `acct:${req.ip ?? 'unknown'}:${String(req.body?.identifier ?? '').trim().toLowerCase() || 'missing'}`,
}));

app.get('/health', async (_req, res) => {
  try { await pool.query('select 1'); res.json({ success: true, service: 'BITS Kurnool API', database: 'connected' }); }
  catch { res.status(503).json({ success: false, message: 'Database unavailable' }); }
});
app.get('/api/openapi.json', (_req, res) => res.sendFile(path.resolve(process.cwd(), 'docs/openapi.json')));
app.use('/api/auth', authRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/attendance', attendanceRouter);
app.use('/api/notices', noticesRouter);
app.use('/api/notifications', notificationsRouter);
app.use('/api/modules', resourcesRouter);
app.use('/api/marks', marksRouter);
app.use('/api/sms-webhook', smsWebhookRouter);
app.use('/api/sms', smsRouter);
app.use('/api/admin', adminRouter);
app.use('/api', (_req, res) => fail(res, 404, 'API route not found', 'NOT_FOUND'));

// Serve the built web app in production.
const webDist = path.resolve(__dirname, '../../web/dist');
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist, { maxAge: '1d', etag: true }));
  app.get('*', (_req, res) => res.sendFile(path.join(webDist, 'index.html')));
}

// Centralised error handler with structured logging and no secret leakage.
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const isProduction = process.env.NODE_ENV === 'production';
  console.error('[API ERROR]', error instanceof Error ? error.stack || error.message : String(error));
  if (error instanceof ZodError) return fail(res, 400, error.issues[0]?.message || 'Invalid request', 'VALIDATION_ERROR');
  return fail(res, 500, isProduction ? 'Unexpected server error' : error instanceof Error ? error.message : 'Unexpected server error', 'INTERNAL_ERROR');
});

const port = Number(process.env.PORT || 3001);
const server = app.listen(port, '0.0.0.0', () => console.log(`BITS Kurnool API listening on http://0.0.0.0:${port}`));
const shutdown = async () => {
  console.log('Shutting down gracefully…');
  server.close();
  await pool.end();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('uncaughtException', (error) => { console.error('[UNCAUGHT EXCEPTION]', error); shutdown(); });
process.on('unhandledRejection', (reason) => { console.error('[UNHANDLED REJECTION]', reason); shutdown(); });
