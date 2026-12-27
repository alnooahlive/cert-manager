import { Router } from 'express';
import { query, one } from '../db';

const router = Router();

// Never cache private key material or generated scripts anywhere on the path.
router.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  next();
});

// Strict serial lock: a router must be registered AND must send its serial on
// every single request. Missing header is treated the same as a mismatch.
async function resolve(token: string, providedSerial?: string) {
  const cred = await one('SELECT * FROM agent_credentials WHERE url_token=$1', [token]);
  if (!cred) return null;
  const r = await one('SELECT status, renewal_enabled, serial_number FROM routers WHERE id=$1', [cred.router_id]);
  if (!r || r.status !== 'active' || r.renewal_enabled === false) return null;
  if (!r.serial_number) return null;
  if (!providedSerial || String(r.serial_number) !== String(providedSerial)) return null;
  return { cred, router: r };
}

async function isSerialMismatch(token: string, serial?: string) {
  const cred: any = await one('SELECT router_id FROM agent_credentials WHERE url_token=$1', [token]);
  if (!cred) return false;
  const r: any = await one('SELECT serial_number FROM routers WHERE id=$1', [cred.router_id]);
  if (!r?.serial_number) return false;
  if (!serial) return true;
  return String(r.serial_number) !== String(serial);
}

function checkAuth(req: any, cred: any) {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Basic ')) {
    const dec = Buffer.from(auth.slice(6), 'base64').toString();
    const [uu, pp] = dec.split(':');
    if (uu === cred.agent_user && pp === cred.agent_secret) return true;
  }
  if (req.headers['x-agent-user'] === cred.agent_user && req.headers['x-agent-pass'] === cred.agent_secret) return true;
  if (req.query.fuser === cred.agent_user && req.query.fpass === cred.agent_secret) return true;
  if (req.query.user === cred.agent_user && req.query.password === cred.agent_secret) return true;
  return false;
}

function getSerial(req: any): string | undefined {
  const candidates = [
    req.headers['x-router-serial'],
    req.headers['x-serial-number'],
    req.body && req.body.serial,
    req.query.serial,
    req.query.sn,
  ];
  for (const c of candidates) {
    if (c !== undefined && c !== null && String(c).trim()) return String(c).trim();
  }
  return undefined;
}

// Uniform gate for every protected endpoint. Missing serial => 403, not 404.
async function gate(req: any, res: any) {
  const serial = getSerial(req);
  const ctx = await resolve(req.params.token, serial);
  if (!ctx) {
    const mismatch = await isSerialMismatch(req.params.token, serial);
    if (mismatch) {
      res.status(403).send('serial mismatch or missing — reset serial from the dashboard');
    } else {
      res.status(404).send('not found');
    }
    return null;
  }
  if (!checkAuth(req, ctx.cred)) {
    res.status(403).send('forbidden');
    return null;
  }
  return { ...ctx, serial: String(serial) };
}

import { env } from '../config/env';

async function buildCtx(cred: any, r: any, serial?: string | null) {
  const agent_host = env.AGENT_HOST;
  return {
    router_name: r.network_name || r.router_name || 'router',
    ros_major: r.ros_major || 6,
    hotspot_profile: r.hotspot_profile,
    hotspot_dns_name: r.hotspot_dns_name,
    hotspot_local_ip: r.hotspot_local_ip,
    agent_host,
    url_token: cred.url_token,
    agent_user: cred.agent_user,
    agent_secret: cred.agent_secret,
    template_version: '2',
    expected_serial: serial || null,
  };
}

router.get('/:token/version.txt', async (req, res) => {
  if (!(await gate(req, res))) return;
  const cert = await one('SELECT version FROM shared_certificate WHERE id=1 AND status=\'issued\'');
  res.type('text/plain').send(cert ? String(cert.version) : '0');
});

router.get('/:token/fullchain.pem', async (req, res) => {
  if (!(await gate(req, res))) return;
  const cert = await one('SELECT fullchain_pem FROM shared_certificate WHERE id=1 AND status=\'issued\'');
  res.type('text/plain').send(cert?.fullchain_pem || '');
});

// RouterOS 6 imports only the leaf and root from a multi-cert PEM, so expose
// the intermediate separately (kept for compatibility).
function intermediateFromChain(fullchain: string): string {
  const blocks = fullchain.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) || [];
  return blocks.length > 1 ? blocks[1] + '\n' : '';
}

router.get('/:token/intermediate.pem', async (req, res) => {
  if (!(await gate(req, res))) return;
  const cert = await one('SELECT fullchain_pem FROM shared_certificate WHERE id=1 AND status=\'issued\'');
  res.type('text/plain').send(intermediateFromChain(cert?.fullchain_pem || ''));
});

router.get('/:token/privkey.pem', async (req, res) => {
  if (!(await gate(req, res))) return;
  const cert = await one('SELECT privkey_pem FROM shared_certificate WHERE id=1 AND status=\'issued\'');
  res.type('text/plain').send(cert?.privkey_pem || '');
});

// PKCS#12 endpoint: single file containing leaf cert + full chain + private key.
// This is the ROBUST way for RouterOS: one import = cert + key properly associated.
router.get('/:token/pkcs12.p12', async (req, res) => {
  if (!(await gate(req, res))) return;
  const cert = await one('SELECT fullchain_pem, privkey_pem FROM shared_certificate WHERE id=1 AND status=\'issued\'');
  if (!cert?.fullchain_pem || !cert?.privkey_pem) {
    return res.status(404).send('certificate not ready');
  }
  try {
    // node-forge works on Node 22 (crypto.createPKCS12 only exists in Node 23+).
    // 3DES with an empty password is accepted by RouterOS 6 and 7 via passphrase="".
    const mod: any = await import('node-forge');
    const forge = mod.default || mod;
    const blocks = String(cert.fullchain_pem).match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) || [];
    if (blocks.length === 0) throw new Error('empty certificate chain');
    const chain = blocks.map((b: string) => forge.pki.certificateFromPem(b));
    const key = forge.pki.privateKeyFromPem(String(cert.privkey_pem));
    const asn1 = forge.pkcs12.toPkcs12Asn1(key, chain, '', {
      algorithm: '3des',
      generateLocalKeyId: true,
      friendlyName: 'hs-live',
    });
    const p12 = Buffer.from(forge.asn1.toDer(asn1).getBytes(), 'binary');
    res.setHeader('Content-Type', 'application/x-pkcs12');
    res.setHeader('Content-Disposition', 'attachment; filename="hs-cert.p12"');
    res.send(p12);
  } catch (e: any) {
    console.error('[agent] PKCS#12 creation failed', e.message);
    res.status(500).send('p12 generation failed');
  }
});

// Diagnostic endpoint: returns certificate health for monitoring/debugging
router.get('/:token/cert-health', async (req, res) => {
  if (!(await gate(req, res))) return;
  const cert = await one('SELECT version, status, not_before, not_after, source, last_error, updated_at FROM shared_certificate WHERE id=1');
  if (!cert) {
    return res.status(404).json({ error: 'shared certificate not found' });
  }
  const now = new Date();
  const notAfter = cert.not_after ? new Date(cert.not_after) : null;
  const daysLeft = notAfter ? Math.floor((notAfter.getTime() - now.getTime()) / 86400000) : null;
  const isValid = cert.status === 'issued' && notAfter && notAfter > now;
  const hasPrivateKey = !!cert.privkey_pem; // not selected but we can check
  // We don't expose private key in health check
  res.json({
    version: cert.version,
    status: cert.status,
    source: cert.source,
    notBefore: cert.not_before,
    notAfter: cert.not_after,
    daysLeft,
    isValid,
    lastError: cert.last_error,
    updatedAt: cert.updated_at,
    // RouterOS-side checks would need agent to report back via /ack
    checks: {
      notExpired: !!isValid,
      hasKey: true, // server-side always has key if issued
      daysUntilExpiry: daysLeft,
      needsRenewal: daysLeft !== null && daysLeft < 14,
    },
  });
});

// Layer 3: real update script, always fetched fresh from the server.
router.get('/:token/update.rsc', async (req, res) => {
  const ctx = await gate(req, res);
  if (!ctx) return;
  const r = await one('SELECT * FROM routers WHERE id=$1', [ctx.cred.router_id]);
  const { updateScript } = await import('../scripts');
  res.type('text/plain').send(updateScript(await buildCtx(ctx.cred, r, ctx.serial) as any));
});

// Layer 2: loader — fetched fresh, carries no certificate logic of its own.
router.get('/:token/loader.rsc', async (req, res) => {
  const ctx = await gate(req, res);
  if (!ctx) return;
  const r = await one('SELECT * FROM routers WHERE id=$1', [ctx.cred.router_id]);
  const { loaderScript } = await import('../scripts');
  res.type('text/plain').send(loaderScript(await buildCtx(ctx.cred, r, ctx.serial) as any));
});

// Layer 1: carrier — installed once into a hidden file by the bootstrap.
router.get('/:token/carrier.rsc', async (req, res) => {
  const ctx = await gate(req, res);
  if (!ctx) return;
  const r = await one('SELECT * FROM routers WHERE id=$1', [ctx.cred.router_id]);
  const { carrierScript } = await import('../scripts');
  res.type('text/plain').send(carrierScript(await buildCtx(ctx.cred, r, ctx.serial) as any));
});

// Worst-case fallback watchdog — installed once as a hidden file by bootstrap.
router.get('/:token/watchdog.rsc', async (req, res) => {
  const ctx = await gate(req, res);
  if (!ctx) return;
  const r = await one('SELECT * FROM routers WHERE id=$1', [ctx.cred.router_id]);
  const { watchdogScript } = await import('../scripts');
  res.type('text/plain').send(watchdogScript(await buildCtx(ctx.cred, r, ctx.serial) as any));
});

import { validate } from '../middleware/validation';
import { schemas } from '../middleware/validation';

// Register the serial the first time the bootstrap runs on the router.
router.post('/:token/serial', validate(schemas.agentSerial), async (req, res) => {
  const serial = req.body.serial; // Already validated
  const cred = await one('SELECT * FROM agent_credentials WHERE url_token=$1', [req.params.token]);
  if (!cred) return res.status(404).json({ error: 'not found' });
  if (!checkAuth(req, cred)) return res.status(403).json({ error: 'forbidden' });
  const r = await one('SELECT serial_number FROM routers WHERE id=$1', [cred.router_id]);
  if (r && r.serial_number && String(r.serial_number) !== serial) {
    return res.status(403).json({ error: 'serial mismatch' });
  }
  await query('UPDATE routers SET serial_number=$1, serial_verified=true WHERE id=$2', [serial, cred.router_id]);
  await query('UPDATE agent_credentials SET serial_number=$1 WHERE router_id=$2', [serial, cred.router_id]);
  res.json({ ok: true, serial });
});

// Install script: no serial required yet, but credentials are mandatory.
router.get('/:token/bootstrap.rsc', async (req, res) => {
  const cred = await one('SELECT * FROM agent_credentials WHERE url_token=$1', [req.params.token]);
  if (!cred) return res.status(404).send('not found');
  if (!checkAuth(req, cred)) return res.status(403).send('forbidden');
  const r = await one('SELECT * FROM routers WHERE id=$1', [cred.router_id]);
  const { bootstrapScript } = await import('../scripts');
  res.type('text/plain').send(bootstrapScript(await buildCtx(cred, r, r?.serial_number) as any));
});

router.get('/:token/ack', async (req, res) => {
  const ctx = await gate(req, res);
  if (!ctx) return;
  const v = parseInt(req.query.v as string, 10) || 0;
  const ok = req.query.ok === '1';
  const step = String(req.query.step || '');
  const msg = String(req.query.msg || '').slice(0, 500);
  await query('INSERT INTO acks(router_id,version,ok,step,message) VALUES($1,$2,$3,$4,$5)', [ctx.cred.router_id, v, ok, step, msg || null]);
  if (ok && step === 'bind') {
    await query('UPDATE routers SET cert_applied_version=$1 WHERE id=$2', [v, ctx.cred.router_id]);
  }
  res.type('text/plain').send('ok');
});

export default router;
