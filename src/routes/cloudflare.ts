import { Router } from 'express';
import { authMiddleware } from '../auth';
import { checkDns, ensureARecord, auditDns, repairDns } from '../cloudflare';
import { BASE_DOMAIN, ORIGIN_IP } from '../config';
import { validate } from '../middleware/validation';
import { schemas } from '../middleware/validation';

const router = Router();
router.use(authMiddleware);

router.get('/check', async (req, res) => {
  const name = String(req.query.name || process.env.AGENT_HOST);
  const r = await checkDns(name);
  res.json(r);
});

router.post('/ensure-a', validate(schemas.cloudflareEnsureA), async (req, res) => {
  const { name, ip } = req.body; // Already validated
  try {
    const id = await ensureARecord(name, ip);
    res.json({ ok: true, id });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
});

router.get('/audit', async (req, res) => {
  try {
    const ip = String(req.query.ip || ORIGIN_IP);
    res.json(await auditDns(BASE_DOMAIN, ip || undefined));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post('/repair', validate(schemas.cloudflareRepair), async (req, res) => {
  try {
    const ip = req.body?.ip || ORIGIN_IP; // Already validated
    res.json(await repairDns(BASE_DOMAIN, ip || undefined));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;