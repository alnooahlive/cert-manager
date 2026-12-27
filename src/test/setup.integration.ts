import { vi, beforeAll, afterAll } from 'vitest';
import { Pool } from 'pg';

// Integration test setup - uses real database
const TEST_DB = {
  host: process.env.TEST_DB_HOST || 'localhost',
  port: parseInt(process.env.TEST_DB_PORT || '5432'),
  user: process.env.TEST_DB_USER || 'test',
  password: process.env.TEST_DB_PASSWORD || 'test',
  database: process.env.TEST_DB_NAME || 'certmgr_test',
};

let testPool: Pool | null = null;

export async function getTestPool(): Promise<Pool> {
  if (!testPool) {
    testPool = new Pool({
      ...TEST_DB,
      max: 5,
    });
    // Test connection
    await testPool.query('SELECT 1');
  }
  return testPool;
}

export async function cleanupTestDb(): Promise<void> {
  if (testPool) {
    // Clean up test data in reverse dependency order
    await testPool.query('DELETE FROM provisioning_steps');
    await testPool.query('DELETE FROM provisioning_runs');
    await testPool.query('DELETE FROM acks');
    await testPool.query('DELETE FROM agent_credentials');
    await testPool.query('DELETE FROM certificates');
    await testPool.query('DELETE FROM routers');
    await testPool.query('DELETE FROM customers');
    await testPool.query('DELETE FROM users WHERE email != $1', ['admin@alnooah.pro']);
    await testPool.query('DELETE FROM settings WHERE key NOT IN ($1,$2,$3,$4,$5,$6,$7)', [
      'max_new_certs_per_hour',
      'agent_secret_reveal_hours',
      'bootstrap_reminder_hours',
      'bootstrap_alert_days',
      'rollout_alert_hours',
      'stale_days',
      'key_retention_days',
    ]);
    await testPool.query('DELETE FROM shared_certificate WHERE id = 1');
    await testPool.query('DELETE FROM issuance_locks');
    await testPool.query('DELETE FROM issuance_history');
    await testPool.query('DELETE FROM audit_log');
  }
}

export async function closeTestPool(): Promise<void> {
  if (testPool) {
    await testPool.end();
    testPool = null;
  }
}

// Global test pool for integration tests
beforeAll(async () => {
  // Wait for database to be ready
  let retries = 30;
  while (retries > 0) {
    try {
      const pool = new Pool({ ...TEST_DB, max: 1 });
      await pool.query('SELECT 1');
      await pool.end();
      break;
    } catch {
      retries--;
      if (retries === 0) throw new Error('Database not ready after 30 seconds');
      await new Promise(r => setTimeout(r, 1000));
    }
  }

  await getTestPool();
  await cleanupTestDb();
  console.log('[INTEGRATION TEST SETUP] Database ready and cleaned');
});

afterAll(async () => {
  await cleanupTestDb();
  await closeTestPool();
  console.log('[INTEGRATION TEST TEARDOWN] Database cleaned and closed');
});

// Mock external services for integration tests
vi.mock('acme-client', () => ({
  directory: {
    letsencrypt: {
      staging: 'https://acme-staging-v02.api.letsencrypt.org/directory',
      production: 'https://acme-v02.api.letsencrypt.org/directory',
    },
  },
  Client: vi.fn().mockImplementation(() => ({
    auto: vi.fn().mockResolvedValue('-----BEGIN CERTIFICATE-----\nMOCK-INTEGRATION\n-----END CERTIFICATE-----'),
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

vi.mock('node-cron', () => ({
  schedule: vi.fn().mockReturnValue({ stop: vi.fn() }),
}));

console.log('[INTEGRATION TEST SETUP] External services mocked');