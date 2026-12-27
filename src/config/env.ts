import { z } from 'zod';

// Environment variable schema with validation
const envSchema = z.object({
  // Server
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  CORS_ORIGIN: z.string().optional(),

  // Database
  DATABASE_URL: z.string().url().min(1, 'DATABASE_URL is required'),

  // Session/Auth
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  ADMIN_EMAIL: z.string().email().default('admin@alnooah.pro'),
  ADMIN_PASSWORD: z.string().min(8).default('Admin123!ChangeMe'),
  ADMIN_RESET_PASSWORD: z.enum(['true', 'false']).optional(),

  // Master key for encryption (32 bytes base64)
  MASTER_KEY: z.string().min(44, 'MASTER_KEY must be 32-byte base64 (44 chars)').optional(),

  // ACME / Let's Encrypt
  ACME_ENV: z.enum(['staging', 'production']).default('staging'),
  ACME_EMAIL: z.string().email().default('admin@alnooah.pro'),

  // Agent
  AGENT_HOST: z.string().min(1).default('hotspotmikrotik.alnooah.pro'),

  // Cloudflare
  CLOUDFLARE_API_TOKEN: z.string().min(1, 'CLOUDFLARE_API_TOKEN is required'),
  CLOUDFLARE_ZONE_ID: z.string().min(1, 'CLOUDFLARE_ZONE_ID is required'),
  CLOUDFLARE_PROXIED: z.enum(['true', 'false']).default('true'),

  // Origin IP for DNS
  ORIGIN_IP: z.string().ip({ version: 'v4' }).default('167.233.173.163'),

  // Timezone
  TZ: z.string().default('UTC'),
});

// Parse and validate environment
function parseEnv() {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    const errors = result.error.issues.map(
      (e) => `${e.path.join('.')}: ${e.message}`
    ).join('\n');
    throw new Error(`Environment validation failed:\n${errors}`);
  }

  return result.data;
}

// Validated environment (singleton)
export const env = parseEnv();

// Type-safe access
export type Env = z.infer<typeof envSchema>;

// Helper to check if required secrets are present
export function validateSecrets(): { ok: boolean; missing: string[] } {
  const required = [
    'DATABASE_URL',
    'SESSION_SECRET',
    'CLOUDFLARE_API_TOKEN',
    'CLOUDFLARE_ZONE_ID',
  ];
  const missing = required.filter((k) => !process.env[k]);
  return { ok: missing.length === 0, missing };
}

// Runtime validation (call at startup)
export function validateRuntimeConfig(): void {
  const { ok, missing } = validateSecrets();
  if (!ok) {
    throw new Error(`Missing required secrets: ${missing.join(', ')}`);
  }

  // Validate MASTER_KEY format if present
  if (env.MASTER_KEY) {
    try {
      const decoded = Buffer.from(env.MASTER_KEY, 'base64');
      if (decoded.length !== 32) {
        throw new Error('MASTER_KEY must decode to exactly 32 bytes');
      }
    } catch {
      throw new Error('MASTER_KEY must be valid base64');
    }
  }

  // Warn about staging in production
  if (env.NODE_ENV === 'production' && env.ACME_ENV === 'staging') {
    console.warn('⚠️  WARNING: ACME_ENV is staging in production environment!');
  }
}

export default env;