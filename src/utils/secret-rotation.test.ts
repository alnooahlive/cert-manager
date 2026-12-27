import { describe, it, expect, vi, beforeEach } from 'vitest';
import { rotateAgentSecret, checkSecretHealth } from './secret-rotation';

// Mock the database module
vi.mock('../db', () => ({
  query: vi.fn(),
  one: vi.fn(),
}));

import { query, one } from '../db';

describe('Secret Rotation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('rotateAgentSecret', () => {
    it('should rotate agent secret successfully', async () => {
      // Mock current secret exists
      (one as any).mockResolvedValueOnce({ agent_secret: 'old-secret' });
      // Mock update succeeds
      (query as any).mockResolvedValueOnce({ rows: [] });

      const result = await rotateAgentSecret('test-router-id');

      expect(result.success).toBe(true);
      expect(result.rotated.length).toBe(1);
      expect(result.rotated[0]).toContain('test-router-id');
      expect(result.errors).toHaveLength(0);
      expect(query).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE agent_credentials SET agent_secret'),
        expect.arrayContaining([expect.any(String), expect.any(Date), 'test-router-id'])
      );
    });

    it('should handle database error gracefully', async () => {
      (one as any).mockResolvedValueOnce({ agent_secret: 'old-secret' });
      (query as any).mockRejectedValueOnce(new Error('DB connection failed'));

      const result = await rotateAgentSecret('test-router-id');

      expect(result.success).toBe(false);
      expect(result.errors.length).toBe(1);
      expect(result.errors[0]).toContain('DB connection failed');
    });
  });

  describe('checkSecretHealth', () => {
    it('should return health status with no expired secrets', async () => {
      const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000);
      (query as any).mockResolvedValueOnce([
        { router_id: 'router-1', reveal_until: futureDate.toISOString() },
        { router_id: 'router-2', reveal_until: futureDate.toISOString() },
      ]);

      const health = await checkSecretHealth();

      expect(health.agentSecrets).toHaveLength(2);
      expect(health.agentSecrets.every(s => !s.isExpired)).toBe(true);
      expect(health.recommendations).toContain('Track session secret age in database for rotation scheduling');
    });

    it('should detect expired secrets', async () => {
      const pastDate = new Date(Date.now() - 24 * 60 * 60 * 1000);
      (query as any).mockResolvedValueOnce([
        { router_id: 'router-1', reveal_until: pastDate.toISOString() },
      ]);

      const health = await checkSecretHealth();

      expect(health.agentSecrets[0].isExpired).toBe(true);
      expect(health.recommendations).toContain('1 agent secrets have expired reveal period');
    });
  });
});