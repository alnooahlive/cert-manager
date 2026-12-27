// ACME / certificate helpers (skeleton). Real issuance uses a worker + acme client.
import crypto from 'crypto';

export function generateAgentSecret(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function generateUrlToken(): string {
  return crypto.randomUUID();
}

export function validateCertPem(fullchain: string, privkey: string): { ok: boolean; reason?: string } {
  if (!fullchain.includes('BEGIN CERTIFICATE')) return { ok: false, reason: 'no cert' };
  if (!privkey.includes('PRIVATE KEY')) return { ok: false, reason: 'no key' };
  return { ok: true };
}
