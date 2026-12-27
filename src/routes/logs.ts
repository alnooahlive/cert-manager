import { Router } from 'express';
import { query, one } from '../db';
import { authMiddleware } from '../auth';

const router = Router();
router.use(authMiddleware);

// Recent SSL events from routers (acks) + admin audit log.
router.get('/', async (req, res) => {
  const limit = Math.min(parseInt(String(req.query.limit || '100'), 10) || 100, 500);
  const routerId = req.query.router_id ? String(req.query.router_id) : null;
  const onlyErrors = req.query.errors === '1';

  let sql = `SELECT a.id, a.router_id, r.network_name, r.hotspot_dns_name,
                    a.version, a.ok, a.step, a.message, a.created_at
             FROM acks a
             LEFT JOIN routers r ON r.id = a.router_id`;
  const params: any[] = [];
  const where: string[] = [];
  if (routerId) { params.push(routerId); where.push(`a.router_id = $${params.length}`); }
  if (onlyErrors) where.push('a.ok = false');
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ` ORDER BY a.created_at DESC LIMIT $${params.length + 1}`;
  params.push(limit);

  const rows = await query(sql, params);
  res.json(rows);
});

// Summary of recent errors (last 24h) for dashboard badges.
router.get('/summary', async (_req, res) => {
  const rows = await query(
    `SELECT COUNT(*) FILTER (WHERE ok=false)::int AS errors,
            COUNT(*) FILTER (WHERE ok=true)::int AS successes,
            MAX(created_at) AS last_event
     FROM acks WHERE created_at > now() - interval '24 hours'`
  );
  res.json(rows[0] || { errors: 0, successes: 0, last_event: null });
});

export default router;
