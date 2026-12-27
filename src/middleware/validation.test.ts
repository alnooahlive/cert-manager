import { describe, it, expect, vi } from 'vitest';
import { schemas, validate } from './validation';
import { Request, Response, NextFunction } from 'express';
import { createMockReq, createMockRes, createMockNext } from '../test/test-helpers';

describe('Validation Middleware', () => {
  describe('schemas.networkCreate', () => {
    it('should validate valid network creation data', () => {
      const validData = {
        owner_name: 'Test Owner',
        owner_phone: '+964770123456',
        owner_email: 'owner@test.com',
        network_name: 'test-network',
        network_number: '1',
        hotspot_local_ip: '192.168.1.1',
        hotspot_profile: 'hsprof1',
        hotspot_dns_name: 'test.wifiy.link',
        subscription_months: 12,
        ros_major: 7,
      };

      const result = schemas.networkCreate.safeParse(validData);
      expect(result.success).toBe(true);
    });

    it('should reject missing required fields', () => {
      const invalidData = {
        owner_name: 'Test Owner',
        // missing network_name and hotspot_local_ip
      };

      const result = schemas.networkCreate.safeParse(invalidData);
      expect(result.success).toBe(false);
    });

    it('should reject invalid IP address', () => {
      const invalidData = {
        network_name: 'test',
        hotspot_local_ip: 'not-an-ip',
      };

      const result = schemas.networkCreate.safeParse(invalidData);
      expect(result.success).toBe(false);
    });

    it('should reject invalid email', () => {
      const invalidData = {
        network_name: 'test',
        hotspot_local_ip: '192.168.1.1',
        owner_email: 'not-an-email',
      };

      const result = schemas.networkCreate.safeParse(invalidData);
      expect(result.success).toBe(false);
    });

    it('should reject invalid ros_major', () => {
      const invalidData = {
        network_name: 'test',
        hotspot_local_ip: '192.168.1.1',
        ros_major: 8, // Only 6 or 7 allowed
      };

      const result = schemas.networkCreate.safeParse(invalidData);
      expect(result.success).toBe(false);
    });
  });

  describe('schemas.networkUpdate', () => {
    it('should validate partial update data', () => {
      const updateData = {
        network_name: 'updated-name',
        hotspot_local_ip: '10.0.0.1',
        status: 'active',
        renewal_enabled: false,
      };

      const result = schemas.networkUpdate.safeParse(updateData);
      expect(result.success).toBe(true);
    });

    it('should reject invalid status', () => {
      const updateData = {
        status: 'invalid-status',
      };

      const result = schemas.networkUpdate.safeParse(updateData);
      expect(result.success).toBe(false);
    });
  });

  describe('schemas.customerCreate', () => {
    it('should validate valid customer data', () => {
      const validData = {
        name: 'Test Customer',
        phone: '+964770123456',
        email: 'customer@test.com',
        router_count: 5,
      };

      const result = schemas.customerCreate.safeParse(validData);
      expect(result.success).toBe(true);
    });

    it('should reject missing name', () => {
      const invalidData = {
        phone: '+964770123456',
      };

      const result = schemas.customerCreate.safeParse(invalidData);
      expect(result.success).toBe(false);
    });
  });

  describe('schemas.certImport', () => {
    it('should validate valid certificate import', () => {
      const validData = {
        fullchain_pem: '-----BEGIN CERTIFICATE-----\nMIID...\n-----END CERTIFICATE-----',
        privkey_pem: '-----BEGIN PRIVATE KEY-----\nMIIE...\n-----END PRIVATE KEY-----',
        not_before: '2024-01-01T00:00:00.000Z',
        not_after: '2025-01-01T00:00:00.000Z',
      };

      const result = schemas.certImport.safeParse(validData);
      expect(result.success).toBe(true);
    });

    it('should reject missing certificate', () => {
      const invalidData = {
        privkey_pem: '-----BEGIN PRIVATE KEY-----\nMIIE...\n-----END PRIVATE KEY-----',
      };

      const result = schemas.certImport.safeParse(invalidData);
      expect(result.success).toBe(false);
    });

    it('should reject invalid PEM format', () => {
      const invalidData = {
        fullchain_pem: 'not-a-pem',
        privkey_pem: '-----BEGIN PRIVATE KEY-----\nMIIE...\n-----END PRIVATE KEY-----',
      };

      const result = schemas.certImport.safeParse(invalidData);
      expect(result.success).toBe(false);
    });
  });

  describe('schemas.login', () => {
    it('should validate valid login data', () => {
      const validData = {
        email: 'admin@test.com',
        password: 'securepassword123',
        remember: true,
      };

      const result = schemas.login.safeParse(validData);
      expect(result.success).toBe(true);
    });

    it('should reject short password', () => {
      const invalidData = {
        email: 'admin@test.com',
        password: 'short',
      };

      const result = schemas.login.safeParse(invalidData);
      expect(result.success).toBe(false);
    });
  });

  describe('validate middleware', () => {
    it('should call next() on valid data', async () => {
      const req = createMockReq({ name: 'Test', email: 'test@test.com' });
      const res = createMockRes();
      const next = createMockNext();

      const middleware = validate(schemas.customerCreate);
      middleware(req, res, next);

      expect(next).toHaveBeenCalled();
      expect(res.status).not.toHaveBeenCalled();
    });

    it('should return 400 on invalid data', async () => {
      // Missing required email (optional in schema but let's test a validation failure)
      // Use empty name which fails min(1)
      const req = createMockReq({ name: '' }); // Empty name fails min(1)
      const res = createMockRes();
      const next = createMockNext();

      const middleware = validate(schemas.customerCreate);
      middleware(req, res, next);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: 'Validation failed',
          message: 'بيانات غير صالحة',
        })
      );
      expect(next).not.toHaveBeenCalled();
    });
  });
});