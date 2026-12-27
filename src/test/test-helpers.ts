import { vi } from 'vitest';
import { Request, Response } from 'express';

// Helper to create mock request/response (exported for use in tests)
export const createMockReq = (body = {}, query = {}, params = {}) => ({
  body,
  query,
  params,
  get: vi.fn((header: string) => {
    if (header.toLowerCase() === 'user-agent') return 'test-agent';
    return undefined;
  }),
  ip: '127.0.0.1',
  url: '/test',
  method: 'POST',
}) as unknown as Request;

export const createMockRes = () => {
  const res: Partial<Response> = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    setHeader: vi.fn(),
    getHeader: vi.fn(),
  };
  return res as Response;
};

export const createMockNext = () => vi.fn();