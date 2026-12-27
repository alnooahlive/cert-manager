import { Router } from 'express';
import pool from '../db';
import { checkAgentCertificate } from '../cert-monitor';
import { log } from '../logger';

const router = Router();

// Detailed health check with component status
router.get('/', async (_req, res) => {
  const checks: Record<string, { status: 'ok' | 'degraded' | 'down'; latencyMs?: number; error?: string }> = {};

  // Database
  const dbStart = Date.now();
  try {
    await pool.query('SELECT 1');
    checks.database = { status: 'ok', latencyMs: Date.now() - dbStart };
  } catch (e: any) {
    checks.database = { status: 'down', latencyMs: Date.now() - dbStart, error: e.message };
  }

  // ACME (check if we can reach Let's Encrypt)
  const acmeStart = Date.now();
  try {
    const acme = await import('acme-client');
    const dirUrl = process.env.ACME_ENV === 'production'
      ? acme.directory.letsencrypt.production
      : acme.directory.letsencrypt.staging;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    await fetch(dirUrl, { signal: controller.signal });
    clearTimeout(timeout);
    checks.acme = { status: 'ok', latencyMs: Date.now() - acmeStart };
  } catch (e: any) {
    checks.acme = { status: 'degraded', latencyMs: Date.now() - acmeStart, error: e.message };
  }

  // Cloudflare API
  const cfStart = Date.now();
  try {
    const CF_TOKEN = process.env.CLOUDFLARE_API_TOKEN || '';
    const CF_ZONE = process.env.CLOUDFLARE_ZONE_ID || '';
    if (CF_TOKEN && CF_ZONE) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const r = await fetch(`https://api.cloudflare.com/client/v4/zones/${CF_ZONE}`, {
        headers: { 'Authorization': `Bearer ${CF_TOKEN}` },
        signal: controller.signal,
      });
      clearTimeout(timeout);
      checks.cloudflare = { status: r.ok ? 'ok' : 'degraded', latencyMs: Date.now() - cfStart };
    } else {
      checks.cloudflare = { status: 'degraded', error: 'Not configured' };
    }
  } catch (e: any) {
    checks.cloudflare = { status: 'degraded', latencyMs: Date.now() - cfStart, error: e.message };
  }

  // Shared certificate status
  const certStart = Date.now();
  try {
    const { one } = await import('../db');
    const cert = await one('SELECT status, not_after FROM shared_certificate WHERE id=1');
    if (cert?.status === 'issued' && cert.not_after && new Date(cert.not_after) > new Date()) {
      checks.sharedCertificate = { status: 'ok', latencyMs: Date.now() - certStart };
    } else {
      checks.sharedCertificate = { status: 'degraded', latencyMs: Date.now() - certStart, error: cert?.status || 'none' };
    }
  } catch (e: any) {
    checks.sharedCertificate = { status: 'down', latencyMs: Date.now() - certStart, error: e.message };
  }

  // Overall status
  const overallStatus = Object.values(checks).every(c => c.status === 'ok') ? 'ok'
    : Object.values(checks).some(c => c.status === 'down') ? 'down' : 'degraded';

  const statusCode = overallStatus === 'ok' ? 200 : overallStatus === 'degraded' ? 200 : 503;

  res.status(statusCode).json({
    status: overallStatus,
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    memory: process.memoryUsage(),
    version: process.env.npm_package_version || '0.1.0',
    environment: process.env.NODE_ENV || 'development',
    checks,
  });
});

// Agent certificate health
router.get('/agent-cert', async (_req, res) => {
  res.json(await checkAgentCertificate());
});

// Readiness probe (for Kubernetes/Coolify)
router.get('/ready', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ready: true });
  } catch {
    res.status(503).json({ ready: false });
  }
});

// Liveness probe
router.get('/live', (_req, res) => {
  res.json({ alive: true, pid: process.pid });
});

export default router;
