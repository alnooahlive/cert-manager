import { vi } from 'vitest';

// Set up required environment variables for all tests
process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
process.env.SESSION_SECRET = 'test-secret-key-for-testing-32chars-long-enough';
process.env.CLOUDFLARE_API_TOKEN = 'test-token';
process.env.CLOUDFLARE_ZONE_ID = 'test-zone';
process.env.MASTER_KEY = 'dGVzdC1tYXN0ZXJrZXktdGhlc2VjcmV0LXRoaXJ0eTJieXRlcw==';
process.env.ACME_ENV = 'staging';
process.env.ACME_EMAIL = 'test@example.com';
process.env.AGENT_HOST = 'test.example.com';
process.env.CLOUDFLARE_PROXIED = 'true';
process.env.ORIGIN_IP = '127.0.0.1';
process.env.TZ = 'UTC';
process.env.LOG_LEVEL = 'fatal';
process.env.CORS_ORIGIN = 'http://localhost:3000';
process.env.ADMIN_EMAIL = 'admin@test.com';
process.env.ADMIN_PASSWORD = 'Test123!ChangeMe';

// Mock console methods to reduce noise in tests
const originalConsole = { ...console };
global.console = {
  ...console,
  log: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
};

// Mock fetch for external API calls
global.fetch = vi.fn();

// Mock crypto globally
vi.stubGlobal('crypto', {
  randomUUID: () => 'test-uuid-' + Math.random().toString(36).substr(2, 9),
  randomBytes: (size: number) => Buffer.from('a'.repeat(size)),
  createHash: () => ({
    update: () => ({ digest: () => 'test-hash' }),
  }),
  createHmac: () => ({
    update: () => ({ digest: () => 'test-hmac' }),
  }),
  createPKCS12: (cert: string, key: string, pass: string) => Buffer.from('mock-pkcs12'),
});

// Mock acme-client
vi.mock('acme-client', () => ({
  directory: {
    letsencrypt: {
      staging: 'https://acme-staging-v02.api.letsencrypt.org/directory',
      production: 'https://acme-v02.api.letsencrypt.org/directory',
    },
  },
  Client: vi.fn().mockImplementation(() => ({
    auto: vi.fn().mockResolvedValue('-----BEGIN CERTIFICATE-----\nMOCK\n-----END CERTIFICATE-----'),
  })),
  crypto: {
    createPrivateKey: vi.fn().mockReturnValue('mock-key'),
    createCsr: vi.fn().mockResolvedValue(['mock-key', 'mock-csr']),
    readCertificateInfo: vi.fn().mockReturnValue({
      notAfter: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
      notBefore: new Date(),
    }),
  },
}));

// Mock pg Pool
vi.mock('pg', () => ({
  Pool: vi.fn().mockImplementation(() => ({
    query: vi.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
    end: vi.fn().mockResolvedValue(undefined),
    on: vi.fn(),
  })),
}));

// Mock node-cron
vi.mock('node-cron', () => ({
  schedule: vi.fn().mockReturnValue({ stop: vi.fn() }),
}));

console.log('[TEST SETUP] Unit test environment configured');