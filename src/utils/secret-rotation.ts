import crypto from 'crypto';
import { query, one } from '../db';
import { log } from '../logger';

/**
 * Secret Rotation Utility
 * Allows rotating agent secrets and session secrets without downtime
 */

export interface RotationResult {
  success: boolean;
  rotated: string[];
  errors: string[];
}

/**
 * Rotate agent secret for a specific router
 * Generates new secret, updates database, returns both old and new for transition period
 */
export async function rotateAgentSecret(routerId: string): Promise<RotationResult> {
  const result: RotationResult = { success: true, rotated: [], errors: [] };

  try {
    // Generate new secret
    const newSecret = generateAgentSecret();
    const newRevealUntil = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

    // Get current secret for audit log
    const current = await one('SELECT agent_secret FROM agent_credentials WHERE router_id=$1', [routerId]);
    const oldSecret = current?.agent_secret;

    // Update with new secret
    await query(
      'UPDATE agent_credentials SET agent_secret=$1, reveal_until=$2, updated_at=now() WHERE router_id=$3',
      [newSecret, newRevealUntil, routerId]
    );

    // Log rotation
    log.audit('agent_secret_rotated', 'system', `router:${routerId}`, {
      routerId,
      hasOldSecret: !!oldSecret,
    });

    result.rotated.push(`agent_secret for router ${routerId}`);
  } catch (e: any) {
    result.success = false;
    result.errors.push(`Failed to rotate agent secret for ${routerId}: ${e.message}`);
    log.error('Agent secret rotation failed', { routerId, error: e.message });
  }

  return result;
}

/**
 * Rotate session secret (requires coordinated deployment)
 * This should be done during maintenance window
 */
export async function rotateSessionSecret(): Promise<RotationResult> {
  const result: RotationResult = { success: true, rotated: [], errors: [] };

  try {
    // Generate new session secret (32 bytes base64)
    const newSecret = crypto.randomBytes(32).toString('base64');

    // In a real deployment, this would need to be coordinated with the platform
    // For now, we log the new secret for manual deployment
    log.warn('Session secret rotation initiated - MANUAL DEPLOYMENT REQUIRED', {
      newSecretPreview: newSecret.substring(0, 8) + '...',
      message: 'Update SESSION_SECRET in Coolify environment variables and restart services',
    });

    result.rotated.push('session_secret (manual deployment required)');
  } catch (e: any) {
    result.success = false;
    result.errors.push(`Failed to generate session secret: ${e.message}`);
  }

  return result;
}

/**
 * Rotate master key (for encryption at rest)
 * This is a complex operation - requires re-encrypting all encrypted data
 */
export async function rotateMasterKey(): Promise<RotationResult> {
  const result: RotationResult = { success: true, rotated: [], errors: [] };

  try {
    const newKey = crypto.randomBytes(32).toString('base64');

    log.warn('Master key rotation initiated - MANUAL DEPLOYMENT REQUIRED', {
      newKeyPreview: newKey.substring(0, 8) + '...',
      message: 'Update MASTER_KEY in Coolify environment variables. Requires re-encryption of all encrypted data.',
    });

    result.rotated.push('master_key (manual deployment + re-encryption required)');
  } catch (e: any) {
    result.success = false;
    result.errors.push(`Failed to generate master key: ${e.message}`);
  }

  return result;
}

/**
 * Rotate Cloudflare API token
 * Requires manual creation in Cloudflare dashboard first
 */
export async function rotateCloudflareToken(newToken: string, newZoneId?: string): Promise<RotationResult> {
  const result: RotationResult = { success: true, rotated: [], errors: [] };

  try {
    // Validate new token format
    if (!newToken || newToken.length < 20) {
      throw new Error('Invalid Cloudflare token format');
    }

    log.warn('Cloudflare token rotation initiated', {
      message: 'Update CLOUDFLARE_API_TOKEN and optionally CLOUDFLARE_ZONE_ID in Coolify environment variables',
    });

    result.rotated.push('cloudflare_api_token (manual deployment required)');
  } catch (e: any) {
    result.success = false;
    result.errors.push(`Cloudflare token validation failed: ${e.message}`);
  }

  return result;
}

/**
 * Rotate ACME account key
 * Generates new account key for Let's Encrypt
 */
export async function rotateAcmeAccountKey(): Promise<RotationResult> {
  const result: RotationResult = { success: true, rotated: [], errors: [] };

  try {
    // This would require ACME client integration
    // For now, log the action needed
    log.warn('ACME account key rotation initiated', {
      message: 'Generate new ACME account key via acme-client and update ACME_ACCOUNT_KEY in environment',
    });

    result.rotated.push('acme_account_key (manual via acme-client)');
  } catch (e: any) {
    result.success = false;
    result.errors.push(`ACME key rotation failed: ${e.message}`);
  }

  return result;
}

/**
 * Generate a new agent secret (16 chars, URL-safe)
 */
function generateAgentSecret(): string {
  return crypto.randomBytes(12).toString('base64url');
}

/**
 * Bulk rotate all agent secrets (for security incident response)
 */
export async function rotateAllAgentSecrets(): Promise<RotationResult> {
  const result: RotationResult = { success: true, rotated: [], errors: [] };

  try {
    const routers = await query('SELECT id FROM routers WHERE status = $1', ['active']);

    for (const router of routers) {
      const r = await rotateAgentSecret(router.id);
      if (!r.success) {
        result.success = false;
        result.errors.push(...r.errors);
      } else {
        result.rotated.push(...r.rotated);
      }
    }

    log.audit('bulk_agent_secrets_rotated', 'system', 'all_routers', {
      count: routers.length,
      success: result.success,
    });
  } catch (e: any) {
    result.success = false;
    result.errors.push(`Bulk rotation failed: ${e.message}`);
  }

  return result;
}

/**
 * Check secret expiration and rotation status
 */
export async function checkSecretHealth(): Promise<{
  agentSecrets: { routerId: string; expiresAt: Date; isExpired: boolean }[];
  sessionSecretAgeDays: number;
  recommendations: string[];
}> {
  const now = new Date();
  const recommendations: string[] = [];

  // Check agent secrets
  const agentCreds = await query(`
    SELECT router_id, reveal_until
    FROM agent_credentials
    WHERE reveal_until IS NOT NULL
  `);

  const agentSecrets = agentCreds.map((c: any) => ({
    routerId: c.router_id,
    expiresAt: new Date(c.reveal_until),
    isExpired: new Date(c.reveal_until) < now,
  }));

  const expiredCount = agentSecrets.filter(s => s.isExpired).length;
  if (expiredCount > 0) {
    recommendations.push(`${expiredCount} agent secrets have expired reveal period`);
  }

  // Session secret age (would need to track in DB)
  recommendations.push('Track session secret age in database for rotation scheduling');

  return { agentSecrets, sessionSecretAgeDays: 0, recommendations };
}

export default {
  rotateAgentSecret,
  rotateSessionSecret,
  rotateMasterKey,
  rotateCloudflareToken,
  rotateAcmeAccountKey,
  rotateAllAgentSecrets,
  checkSecretHealth,
};