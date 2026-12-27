import { Request, Response, NextFunction } from 'express';
import { z, ZodSchema, ZodError } from 'zod';
import { log } from '../logger';
import { getRequestLogger } from './request-id';

// Common validation schemas
export const schemas = {
  // UUID validation
  uuid: z.string().uuid({ message: 'معرف غير صالح' }),

  // Pagination
  pagination: z.object({
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().positive().max(100).default(20),
    sort: z.string().optional(),
    order: z.enum(['asc', 'desc']).default('desc'),
  }),

  // Network/Router creation
  networkCreate: z.object({
    owner_name: z.string().min(1).max(100).optional(),
    owner_phone: z.string().max(20).optional(),
    owner_email: z.string().email().max(100).optional(),
    network_name: z.string().min(1).max(100),
    network_number: z.string().max(20).optional(),
    hotspot_local_ip: z.string().ip({ version: 'v4' }).default('192.168.88.1'),
    hotspot_profile: z.string().max(50).default('hsprof1'),
    hotspot_dns_name: z.string().min(1).max(253).optional(),
    subscription_months: z.coerce.number().int().positive().max(120).default(1),
    ros_major: z.union([z.literal(6), z.literal(7)]).optional(),
  }),

  // Network/Router update
  networkUpdate: z.object({
    owner_name: z.string().min(1).max(100).optional(),
    owner_phone: z.string().max(20).optional(),
    owner_email: z.string().email().max(100).optional(),
    network_name: z.string().min(1).max(100).optional(),
    network_number: z.string().max(20).optional(),
    hotspot_local_ip: z.string().ip({ version: 'v4' }).optional().default('192.168.88.1'),
    hotspot_profile: z.string().max(50).optional(),
    hotspot_dns_name: z.string().min(1).max(253).optional(),
    subscription_months: z.coerce.number().int().positive().max(120).optional(),
    ros_major: z.union([z.literal(6), z.literal(7)]).optional(),
    status: z.enum(['active', 'disabled', 'revoked']).optional(),
    renewal_enabled: z.boolean().optional(),
  }),

  // Customer
  customerCreate: z.object({
    name: z.string().min(1).max(100),
    phone: z.string().max(20).optional(),
    email: z.string().email().max(100).optional(),
    router_count: z.coerce.number().int().positive().default(1),
  }),

  customerUpdate: z.object({
    name: z.string().min(1).max(100).optional(),
    phone: z.string().max(20).optional(),
    email: z.string().email().max(100).optional(),
    router_count: z.coerce.number().int().positive().optional(),
  }),

  // Certificate issue
  certIssue: z.object({
    force: z.boolean().default(false),
    router_id: z.string().uuid().optional(),
  }),

  // Certificate import
  certImport: z.object({
    fullchain_pem: z.string().min(1, 'الشهادة مطلوبة').refine(
      (v) => v.includes('BEGIN CERTIFICATE'),
      'صيغة الشهادة غير صحيحة'
    ),
    privkey_pem: z.string().min(1, 'المفتاح الخاص مطلوب').refine(
      (v) => v.includes('PRIVATE KEY'),
      'صيغة المفتاح غير صحيحة'
    ),
    not_before: z.string().datetime().optional(),
    not_after: z.string().datetime().optional(),
  }),

  // Shared certificate issue
  sharedCertIssue: z.object({
    force: z.boolean().default(false),
  }),

  // Cloudflare DNS
  cloudflareEnsureA: z.object({
    name: z.string().min(1).max(253),
    ip: z.string().ip({ version: 'v4' }),
  }),

  cloudflareRepair: z.object({
    ip: z.string().ip({ version: 'v4' }).optional(),
  }),

  cloudflareRotate: z.object({
    token: z.string().min(20, 'Cloudflare token too short'),
    zoneId: z.string().min(1).optional(),
  }),

  // Settings
  settingsUpdate: z.object({
    main_domain: z.string().min(1).max(253).optional(),
  }),

  // Auth
  login: z.object({
    email: z.string().email(),
    password: z.string().min(8).max(128),
    remember: z.boolean().default(false),
  }),

  // Agent serial registration
  agentSerial: z.object({
    serial: z.string().min(4).max(50).regex(/^[A-Za-z0-9_+\/=-]+$/),
  }),

  // PEM file content (for raw endpoints)
  pemContent: z.string().min(1).refine(
    (v) => v.includes('BEGIN') && v.includes('END'),
    'صيغة PEM غير صحيحة'
  ),
};

// Validation middleware factory
export function validate(schema: ZodSchema, source: 'body' | 'query' | 'params' = 'body') {
  return (req: Request, res: Response, next: NextFunction) => {
    const logger = getRequestLogger(req);
    const data = req[source];

    try {
      const parsed = schema.parse(data);
      req[source] = parsed; // Replace with parsed/validated data
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const issues = error.issues.map((e) => ({
          path: e.path.join('.'),
          message: e.message,
          code: e.code,
        }));

        logger.warn({
          validationErrors: issues,
          source,
          path: req.path,
        }, 'Validation failed');

        return res.status(400).json({
          error: 'Validation failed',
          message: 'بيانات غير صالحة',
          details: issues,
        });
      }

      logger.error({ error: String(error) }, 'Unexpected validation error');
      return res.status(500).json({ error: 'Internal validation error' });
    }
  };
}

// Validate multiple sources at once
export function validateAll(validators: Partial<Record<'body' | 'query' | 'params', ZodSchema>>) {
  return (req: Request, res: Response, next: NextFunction) => {
    const logger = getRequestLogger(req);

    for (const [source, schema] of Object.entries(validators)) {
      if (!schema) continue;

      try {
        const parsed = schema.parse(req[source as keyof Request]);
        (req as any)[source] = parsed;
      } catch (error) {
        if (error instanceof ZodError) {
          const issues = error.issues.map((e) => ({
            source,
            path: e.path.join('.'),
            message: e.message,
            code: e.code,
          }));

          logger.warn({ validationErrors: issues, path: req.path }, 'Validation failed');
          return res.status(400).json({
            error: 'Validation failed',
            message: 'بيانات غير صالحة',
            details: issues,
          });
        }
        throw error;
      }
    }
    next();
  };
}

// Sanitize input (strip unknown fields)
export function sanitize(schema: ZodSchema, source: 'body' | 'query' | 'params' = 'body') {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = schema.parse(req[source]);
      req[source] = parsed;
      next();
    } catch {
      // If sanitization fails, let the strict validator handle it
      next();
    }
  };
}

// Custom validation for domain names (must be under BASE_DOMAIN)
import { BASE_DOMAIN, normalizeDomain } from '../config';

export const domainSchema = z.string().min(1).max(253).refine(
  (value) => {
    const normalized = normalizeDomain(value);
    return normalized !== null;
  },
  `الدومين يجب أن يكون ${BASE_DOMAIN} أو نطاقاً فرعياً تحته`
);

export const emailSchema = z.string().email().max(100).toLowerCase();
export const ipv4Schema = z.string().ip({ version: 'v4' });
export const positiveIntSchema = z.coerce.number().int().positive();
export const nonEmptyStringSchema = z.string().min(1).max(500);

export default {
  validate,
  validateAll,
  sanitize,
  schemas,
  domainSchema,
  emailSchema,
  ipv4Schema,
  positiveIntSchema,
  nonEmptyStringSchema,
};