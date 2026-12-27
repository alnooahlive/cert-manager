import pino from 'pino';
import { randomUUID } from 'crypto';

// Global request ID context (async-local-storage would be better for production)
const requestIdContext = new Map<any, string>();

export function setRequestId(req: any, id: string) {
  requestIdContext.set(req, id);
}

export function getRequestId(req: any): string | undefined {
  return requestIdContext.get(req);
}

export function clearRequestId(req: any) {
  requestIdContext.delete(req);
}

// Create logger with pretty print in development, JSON in production
const isProduction = process.env.NODE_ENV === 'production';

export const logger = pino({
  level: process.env.LOG_LEVEL || (isProduction ? 'info' : 'debug'),
  transport: isProduction
    ? undefined
    : {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:standard',
          ignore: 'pid,hostname',
          singleLine: false,
        },
      },
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.body.password',
      'req.body.token',
      'req.body.secret',
      'req.body.agent_secret',
      'req.body.fpass',
      'req.body.pp',
      'res.headers["set-cookie"]',
      '*.password',
      '*.secret',
      '*.token',
      '*.agent_secret',
      '*.privkey_pem',
      '*.api_token',
      '*.api_key',
    ],
    censor: '[REDACTED]',
  },
  base: {
    service: 'cert-manager',
    version: process.env.npm_package_version || '0.1.0',
    environment: process.env.NODE_ENV || 'development',
  },
  formatters: {
    level: (label) => ({ level: label }),
    bindings: (bindings) => ({
      ...bindings,
      timestamp: new Date().toISOString(),
    }),
  },
});

// Child logger factory with request context
export function createRequestLogger(req: any) {
  const requestId = getRequestId(req) || randomUUID();
  return logger.child({
    requestId,
    method: req.method,
    url: req.url,
    ip: req.ip || req.connection?.remoteAddress,
    userAgent: req.get('user-agent'),
    userId: req.user?.id,
  });
}

// Structured log helpers
export const log = {
  info: (msg: string, meta?: object) => logger.info(meta, msg),
  warn: (msg: string, meta?: object) => logger.warn(meta, msg),
  error: (msg: string, meta?: object) => logger.error(meta, msg),
  debug: (msg: string, meta?: object) => logger.debug(meta, msg),
  fatal: (msg: string, meta?: object) => logger.fatal(meta, msg),

  // Domain-specific loggers
  acme: (level: 'info' | 'warn' | 'error', msg: string, meta?: object) =>
    logger.child({ domain: 'acme' })[level](meta, msg),
  agent: (level: 'info' | 'warn' | 'error', msg: string, meta?: object) =>
    logger.child({ domain: 'agent' })[level](meta, msg),
  cert: (level: 'info' | 'warn' | 'error', msg: string, meta?: object) =>
    logger.child({ domain: 'certificate' })[level](meta, msg),
  db: (level: 'info' | 'warn' | 'error', msg: string, meta?: object) =>
    logger.child({ domain: 'database' })[level](meta, msg),
  cloudflare: (level: 'info' | 'warn' | 'error', msg: string, meta?: object) =>
    logger.child({ domain: 'cloudflare' })[level](meta, msg),
  security: (level: 'info' | 'warn' | 'error', msg: string, meta?: object) =>
    logger.child({ domain: 'security' })[level](meta, msg),
  audit: (action: string, actor: string, target: string, meta?: object) =>
    logger.child({ domain: 'audit', action, actor, target }).info(meta, `Audit: ${action} on ${target} by ${actor}`),
};

export default logger;