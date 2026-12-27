import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';

import { logger, log } from './logger';
import { requestIdMiddleware, getRequestLogger } from './middleware/request-id';
import { adaptiveRateLimit, limiters } from './middleware/rate-limit';
import { validate } from './middleware/validation';

import healthRoutes from './routes/health';
import authRoutes from './routes/auth';
import certRoutes from './routes/certificates';
import routerRoutes from './routes/routers';
import networkRoutes from './routes/networks';
import customerRoutes from './routes/customers';
import settingsRoutes from './routes/settings';
import sharedCertRoutes from './routes/shared-certificate';
import agentRoutes from './routes/agent';
import cfRoutes from './routes/cloudflare';
import logsRoutes from './routes/logs';
import metricsRoutes from './routes/metrics';
import secretsRoutes from './routes/secrets';
import openapiRoutes from './routes/openapi';

const app = express();
app.set('trust proxy', 1);

// --- Security Headers (Helmet) ---
// CSP with nonces for inline scripts (dashboard needs this)
const cspDirectives = {
  defaultSrc: ["'self'"],
  scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'", 'https://fonts.googleapis.com'],
  scriptSrcAttr: ["'unsafe-inline'"],
  styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://fonts.gstatic.com'],
  fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
  imgSrc: ["'self'", 'data:', 'https:'],
  connectSrc: ["'self'", 'https://api.cloudflare.com'],
  frameAncestors: ["'none'"],
  baseUri: ["'self'"],
  formAction: ["'self'"],
  frameSrc: ["'none'"],
  objectSrc: ["'none'"],
};

const cspOptions = process.env.NODE_ENV === 'production'
  ? {
      directives: {
        ...cspDirectives,
        upgradeInsecureRequests: [],
      },
    }
  : false;

app.use(helmet({
  contentSecurityPolicy: cspOptions,
  crossOriginEmbedderPolicy: false, // Needed for some integrations
  crossOriginOpenerPolicy: { policy: 'same-origin' },
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  dnsPrefetchControl: { allow: false },
  frameguard: { action: 'deny' },
  hidePoweredBy: true,
  hsts: process.env.NODE_ENV === 'production' ? {
    maxAge: 31536000,
    includeSubDomains: true,
    preload: true,
  } : false,
  ieNoOpen: true,
  noSniff: true,
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  xssFilter: true,
}));

// --- CORS ---
app.use(cors({
  origin: process.env.CORS_ORIGIN?.split(',') || 'https://hotspotmikrotik.alnooah.pro',
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-ID', 'X-Router-Serial'],
  exposedHeaders: ['X-Request-ID'],
  maxAge: 86400,
}));

// --- Body parsing ---
app.use(express.json({ limit: '5mb', strict: true }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));
app.use(cookieParser());

// --- Request ID & Logging (must be early) ---
app.use(requestIdMiddleware);

// --- Rate Limiting (adaptive based on route) ---
app.use(adaptiveRateLimit);

// --- Request logging (after rate limit, before routes) ---
app.use((req, _res, next) => {
  const logger = getRequestLogger(req);
  if (process.env.LOG_LEVEL === 'debug') {
    logger.debug({ query: req.query, params: req.params }, 'Request details');
  }
  next();
});

app.use('/health', healthRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/certificates', certRoutes);
app.use('/api/routers', routerRoutes);
app.use('/api/networks', networkRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/shared-certificate', sharedCertRoutes);
app.use('/api/cloudflare', cfRoutes);
app.use('/api/logs', logsRoutes);
app.use('/agent/v1', agentRoutes);
app.use('/api/metrics', metricsRoutes);
app.use('/api/secrets', secretsRoutes);
app.use('/api', openapiRoutes);

// static frontend
app.use(express.static(path.join(process.cwd(), 'public')));
app.get('/login', (_req, res) => res.sendFile(path.join(process.cwd(), 'public', 'login.html')));
app.get('/dashboard', (_req, res) => res.sendFile(path.join(process.cwd(), 'public', 'dashboard.html')));
app.get('/', (_req, res) => res.sendFile(path.join(process.cwd(), 'public', 'dashboard.html')));

// centralized error handler
app.use((err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const logger = getRequestLogger(req);
  const status = err?.status || 500;
  const message = err?.message || 'internal error';

  logger.error({
    error: message,
    stack: err?.stack,
    status,
    path: req.path,
    method: req.method,
  }, 'Unhandled error');

  // Don't leak internal details in production
  const response = process.env.NODE_ENV === 'production' && status === 500
    ? { error: 'Internal server error' }
    : { error: message };

  res.status(status).json(response);
});

export default app;
