import { Router } from 'express';
import { authMiddleware } from '../auth';
import { validate } from '../middleware/validation';
import { schemas } from '../middleware/validation';
import {
  rotateAgentSecret,
  rotateSessionSecret,
  rotateMasterKey,
  rotateCloudflareToken,
  rotateAcmeAccountKey,
  rotateAllAgentSecrets,
  checkSecretHealth,
} from '../utils/secret-rotation';
import { log } from '../logger';

const router = Router();
router.use(authMiddleware);

// Check secret health
router.get('/health', async (_req, res) => {
  try {
    const health = await checkSecretHealth();
    res.json({ ok: true, ...health });
  } catch (e: any) {
    log.error('Secret health check failed', { error: e.message });
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Rotate agent secret for specific router
router.post('/rotate/agent/:routerId', async (req, res) => {
  try {
    const { routerId } = req.params;
    const result = await rotateAgentSecret(routerId);
    if (result.success) {
      res.json({ ok: true, ...result });
    } else {
      res.status(500).json({ ok: false, ...result });
    }
  } catch (e: any) {
    log.error('Agent secret rotation endpoint failed', { error: e.message });
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Bulk rotate all agent secrets (emergency)
router.post('/rotate/agent/all', async (req, res) => {
  try {
    const result = await rotateAllAgentSecrets();
    if (result.success) {
      res.json({ ok: true, ...result });
    } else {
      res.status(500).json({ ok: false, ...result });
    }
  } catch (e: any) {
    log.error('Bulk agent secret rotation failed', { error: e.message });
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Rotate session secret (manual deployment required)
router.post('/rotate/session', async (req, res) => {
  try {
    const result = await rotateSessionSecret();
    if (result.success) {
      res.json({ ok: true, ...result, warning: 'Manual deployment required - update Coolify env and restart' });
    } else {
      res.status(500).json({ ok: false, ...result });
    }
  } catch (e: any) {
    log.error('Session secret rotation failed', { error: e.message });
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Rotate master key (manual deployment + re-encryption required)
router.post('/rotate/master', async (req, res) => {
  try {
    const result = await rotateMasterKey();
    if (result.success) {
      res.json({ ok: true, ...result, warning: 'Manual deployment + data re-encryption required' });
    } else {
      res.status(500).json({ ok: false, ...result });
    }
  } catch (e: any) {
    log.error('Master key rotation failed', { error: e.message });
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Rotate Cloudflare token
router.post('/rotate/cloudflare', validate(schemas.cloudflareRotate), async (req, res) => {
  try {
    const { token, zoneId } = req.body;
    const result = await rotateCloudflareToken(token, zoneId);
    if (result.success) {
      res.json({ ok: true, ...result, warning: 'Manual deployment required - update Coolify env' });
    } else {
      res.status(500).json({ ok: false, ...result });
    }
  } catch (e: any) {
    log.error('Cloudflare token rotation failed', { error: e.message });
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Rotate ACME account key
router.post('/rotate/acme', async (req, res) => {
  try {
    const result = await rotateAcmeAccountKey();
    if (result.success) {
      res.json({ ok: true, ...result, warning: 'Manual via acme-client required' });
    } else {
      res.status(500).json({ ok: false, ...result });
    }
  } catch (e: any) {
    log.error('ACME key rotation failed', { error: e.message });
    res.status(500).json({ ok: false, error: e.message });
  }
});

export default router;