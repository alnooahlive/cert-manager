import rateLimit, { RateLimitRequestHandler } from 'express-rate-limit';
import { Request, Response, NextFunction } from 'express';
import { log } from '../logger';

// Extend Express Request type for rateLimit and user
declare global {
  namespace Express {
    interface Request {
      rateLimit?: {
        limit: number;
        current: number;
        remaining: number;
        resetTime: number;
      };
      user?: { id: string; email: string };
    }
  }
}

// Default configuration
const defaultOptions = {
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
  handler: (req: Request, res: Response) => {
    log.security('warn', 'Rate limit exceeded', {
      ip: req.ip,
      path: req.path,
      method: req.method,
      userAgent: req.get('user-agent'),
    });
    res.status(429).json({
      error: 'Too many requests',
      message: 'Rate limit exceeded. Please try again later.',
      retryAfter: Math.ceil((req.rateLimit?.resetTime || Date.now() + 15 * 60 * 1000 - Date.now()) / 1000),
    });
  },
  skip: (req: Request) => {
    // Skip health checks and static assets
    return req.path.startsWith('/health') ||
           req.path.startsWith('/agent/v1/') || // Agent has its own auth
           req.path === '/' ||
           req.path === '/login' ||
           req.path === '/dashboard' ||
           req.path.startsWith('/static/');
  },
};

// Create limiter with custom options
export function createLimiter(options: Record<string, any> = {}): RateLimitRequestHandler {
  return rateLimit({ ...defaultOptions, ...options } as any);
}

// Pre-configured limiters for different endpoint types
export const limiters = {
  // Strict: Auth endpoints
  auth: createLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    keyGenerator: (req: Request) => `auth:${req.ip}`,
    message: 'Too many authentication attempts. Please try again in 15 minutes.',
  }),

  // Moderate: API write operations
  apiWrite: createLimiter({
    windowMs: 60 * 1000, // 1 minute
    max: 30,
    keyGenerator: (req: Request) => `api-write:${req.ip}:${req.user?.id || 'anon'}`,
  }),

  // Generous: API read operations
  apiRead: createLimiter({
    windowMs: 60 * 1000,
    max: 120,
    keyGenerator: (req: Request) => `api-read:${req.ip}:${req.user?.id || 'anon'}`,
  }),

  // Strict: Certificate operations (expensive)
  certOps: createLimiter({
    windowMs: 60 * 60 * 1000, // 1 hour
    max: 10,
    keyGenerator: (req: Request) => `cert-ops:${req.ip}:${req.user?.id || 'anon'}`,
  }),

  // Very strict: Cloudflare operations
  cloudflare: createLimiter({
    windowMs: 60 * 60 * 1000, // 1 hour
    max: 5,
    keyGenerator: (req: Request) => `cf:${req.ip}:${req.user?.id || 'anon'}`,
  }),

  // Generous: Static assets (handled by skip in default)
  static: createLimiter({
    windowMs: 60 * 1000,
    max: 200,
    skip: () => true, // effectively disabled for static
  }),

  // Agent endpoints (serial-locked, so per-router not per-IP)
  agent: createLimiter({
    windowMs: 60 * 1000,
    max: 60, // 60 req/min per router (serial)
    keyGenerator: (req: Request) => `agent:${req.params.token || req.ip}`,
    skip: (req: Request) => req.path.includes('/serial'), // Allow serial registration
  }),
};

// Middleware to apply appropriate limiter based on route
export function adaptiveRateLimit(req: Request, res: Response, next: NextFunction) {
  const path = req.path;

  if (path.startsWith('/api/auth/')) {
    return limiters.auth(req, res, next);
  }
  if (path.startsWith('/api/cloudflare/')) {
    return limiters.cloudflare(req, res, next);
  }
  if (path.startsWith('/api/shared-certificate/issue') ||
      (path.startsWith('/api/routers/') && req.method === 'POST') ||
      (path.startsWith('/api/certificates/') && req.method !== 'GET')) {
    return limiters.certOps(req, res, next);
  }
  if (path.startsWith('/api/') && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    return limiters.apiWrite(req, res, next);
  }
  if (path.startsWith('/api/')) {
    return limiters.apiRead(req, res, next);
  }
  if (path.startsWith('/agent/v1/')) {
    return limiters.agent(req, res, next);
  }

  // Default for unmatched routes
  return limiters.apiRead(req, res, next);
}

// Export for manual use
export { rateLimit };
export default limiters;