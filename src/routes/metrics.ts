import { Router } from 'express';
import pool from '../db';
import { log } from '../logger';
import { authMiddleware } from '../auth';

const router = Router();

// Protect metrics endpoint
router.use(authMiddleware);

// Prometheus-compatible metrics
router.get('/', async (_req, res) => {
  const metrics: string[] = [];

  // Process metrics
  const mem = process.memoryUsage();
  metrics.push(`# HELP process_memory_bytes Memory usage in bytes`);
  metrics.push(`# TYPE process_memory_bytes gauge`);
  metrics.push(`process_memory_bytes{type="rss"} ${mem.rss}`);
  metrics.push(`process_memory_bytes{type="heapUsed"} ${mem.heapUsed}`);
  metrics.push(`process_memory_bytes{type="heapTotal"} ${mem.heapTotal}`);
  metrics.push(`process_memory_bytes{type="external"} ${mem.external}`);

  metrics.push(`# HELP process_uptime_seconds Process uptime in seconds`);
  metrics.push(`# TYPE process_uptime_seconds gauge`);
  metrics.push(`process_uptime_seconds ${process.uptime()}`);

  metrics.push(`# HELP process_cpu_seconds_total Total CPU time in seconds`);
  metrics.push(`# TYPE process_cpu_seconds_total counter`);
  const cpu = process.cpuUsage();
  metrics.push(`process_cpu_seconds_total{type="user"} ${cpu.user / 1e6}`);
  metrics.push(`process_cpu_seconds_total{type="system"} ${cpu.system / 1e6}`);

  // Database metrics
  try {
    const dbStats = await pool.query(`
      SELECT
        (SELECT count(*) FROM users) as users_total,
        (SELECT count(*) FROM routers WHERE status='active') as routers_active,
        (SELECT count(*) FROM routers) as routers_total,
        (SELECT count(*) FROM certificates WHERE status='issued') as certs_issued,
        (SELECT count(*) FROM certificates) as certs_total,
        (SELECT count(*) FROM customers) as customers_total,
        (SELECT count(*) FROM provisioning_runs WHERE status='pending') as runs_pending,
        (SELECT count(*) FROM provisioning_runs WHERE status='failed') as runs_failed,
        (SELECT version FROM shared_certificate WHERE id=1) as shared_cert_version,
        (SELECT status FROM shared_certificate WHERE id=1) as shared_cert_status
    `);
    const s = dbStats.rows[0];
    metrics.push(`# HELP app_users_total Total users`);
    metrics.push(`# TYPE app_users_total gauge`);
    metrics.push(`app_users_total ${s?.users_total || 0}`);
    metrics.push(`app_routers_active ${s?.routers_active || 0}`);
    metrics.push(`app_routers_total ${s?.routers_total || 0}`);
    metrics.push(`app_certificates_issued ${s?.certs_issued || 0}`);
    metrics.push(`app_certificates_total ${s?.certs_total || 0}`);
    metrics.push(`app_customers_total ${s?.customers_total || 0}`);
    metrics.push(`app_provisioning_runs_pending ${s?.runs_pending || 0}`);
    metrics.push(`app_provisioning_runs_failed ${s?.runs_failed || 0}`);
    metrics.push(`app_shared_cert_version ${s?.shared_cert_version || 0}`);
    metrics.push(`app_shared_cert_status_${s?.shared_cert_status || 'none'} 1`);
  } catch (e: any) {
    log.error('Failed to collect DB metrics', { error: String(e?.message || e) });
  }

  // HTTP request metrics (would need to be collected via middleware)
  // This is a placeholder - in production use prom-client
  metrics.push(`# HELP http_requests_total Total HTTP requests`);
  metrics.push(`# TYPE http_requests_total counter`);
  metrics.push(`http_requests_total{method="GET",path="/health",status="200"} 0`);
  metrics.push(`http_requests_total{method="POST",path="/api/auth/login",status="200"} 0`);

  res.set('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
  res.send(metrics.join('\n') + '\n');
});

// JSON format for debugging
router.get('/json', async (_req, res) => {
  const mem = process.memoryUsage();
  const cpu = process.cpuUsage();

  let dbMetrics: any = {};
  try {
    const dbStats = await pool.query(`
      SELECT
        (SELECT count(*) FROM users) as users_total,
        (SELECT count(*) FROM routers WHERE status='active') as routers_active,
        (SELECT count(*) FROM routers) as routers_total,
        (SELECT count(*) FROM certificates WHERE status='issued') as certs_issued,
        (SELECT count(*) FROM certificates) as certs_total,
        (SELECT count(*) FROM customers) as customers_total
    `);
    dbMetrics = dbStats.rows[0] || {};
  } catch (e: any) {
    dbMetrics = { error: String(e?.message || e) };
  }

  res.json({
    process: {
      uptime: process.uptime(),
      memory: mem,
      cpu: { user: cpu.user / 1e6, system: cpu.system / 1e6 },
      pid: process.pid,
      version: process.version,
      platform: process.platform,
    },
    database: dbMetrics,
    timestamp: new Date().toISOString(),
  });
});

export default router;