import { Router } from 'express';
import { authMiddleware } from '../auth';

const router = Router();

// OpenAPI 3.0 specification
const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Cert Manager API',
    version: '2.0.0',
    description: 'Mikrotik Hotspot SSL Certificate Manager API',
    contact: {
      name: 'Fiber Tech',
      email: 'admin@alnooah.pro',
    },
  },
  servers: [
    { url: '/api', description: 'API base path' },
    { url: '/agent/v1', description: 'Agent API base path' },
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      cookieAuth: { type: 'apiKey', in: 'cookie', name: 'token' },
      basicAuth: { type: 'http', scheme: 'basic' },
      agentAuth: {
        type: 'apiKey',
        in: 'header',
        name: 'X-Router-Serial',
        description: 'Router serial number for agent authentication',
      },
    },
    schemas: {
      // Common
      Error: {
        type: 'object',
        properties: { error: { type: 'string' }, message: { type: 'string' }, details: { type: 'array' } },
      },
      Pagination: {
        type: 'object',
        properties: {
          page: { type: 'integer', minimum: 1, default: 1 },
          limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
          sort: { type: 'string' },
          order: { type: 'string', enum: ['asc', 'desc'], default: 'desc' },
        },
      },
      // Router
      Router: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          customer_id: { type: 'string', format: 'uuid', nullable: true },
          customer_name: { type: 'string', nullable: true },
          phone: { type: 'string', nullable: true },
          email: { type: 'string', nullable: true },
          router_name: { type: 'string' },
          ros_major: { type: 'integer', enum: [6, 7], nullable: true },
          hotspot_profile: { type: 'string' },
          hotspot_local_ip: { type: 'string', format: 'ipv4' },
          hotspot_dns_name: { type: 'string' },
          subscription_months: { type: 'integer' },
          network_name: { type: 'string' },
          network_number: { type: 'string', nullable: true },
          status: { type: 'string', enum: ['active', 'disabled', 'revoked'] },
          renewal_enabled: { type: 'boolean' },
          serial_number: { type: 'string', nullable: true },
          cert_applied_version: { type: 'integer', nullable: true },
          created_at: { type: 'string', format: 'date-time' },
          updated_at: { type: 'string', format: 'date-time' },
        },
      },
      // Customer
      Customer: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          name: { type: 'string' },
          phone: { type: 'string', nullable: true },
          email: { type: 'string', nullable: true },
          router_count: { type: 'integer' },
          actual_routers: { type: 'integer' },
          created_at: { type: 'string', format: 'date-time' },
          updated_at: { type: 'string', format: 'date-time' },
        },
      },
      // Certificate
      Certificate: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          router_id: { type: 'string', format: 'uuid', nullable: true },
          version: { type: 'integer' },
          status: { type: 'string', enum: ['pending', 'issued', 'revoked', 'expired'] },
          source: { type: 'string', enum: ['acme', 'imported', 'restored'] },
          acme_managed: { type: 'boolean' },
          fullchain_pem: { type: 'string' },
          privkey_pem: { type: 'string' },
          not_before: { type: 'string', format: 'date-time', nullable: true },
          not_after: { type: 'string', format: 'date-time', nullable: true },
          last_applied_version: { type: 'integer', nullable: true },
          renewal_enabled: { type: 'boolean' },
          created_at: { type: 'string', format: 'date-time' },
          updated_at: { type: 'string', format: 'date-time' },
        },
      },
      // Shared Certificate
      SharedCertificate: {
        type: 'object',
        properties: {
          exists: { type: 'boolean' },
          valid: { type: 'boolean' },
          version: { type: 'integer', nullable: true },
          notAfter: { type: 'string', format: 'date-time', nullable: true },
          domain: { type: 'string' },
          covers: { type: 'array', items: { type: 'string' } },
          source: { type: 'string', nullable: true },
          reason: { type: 'string', nullable: true },
          lastError: { type: 'string', nullable: true },
          lastIssueAt: { type: 'string', format: 'date-time', nullable: true },
        },
      },
      // Agent Credentials
      AgentCredentials: {
        type: 'object',
        properties: {
          url_token: { type: 'string' },
          agent_user: { type: 'string' },
          agent_secret: { type: 'string' },
          reveal_until: { type: 'string', format: 'date-time' },
        },
      },
      // Health Check
      HealthCheck: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['ok', 'degraded', 'down'] },
          timestamp: { type: 'string', format: 'date-time' },
          uptime: { type: 'number' },
          memory: { type: 'object' },
          version: { type: 'string' },
          environment: { type: 'string' },
          checks: {
            type: 'object',
            properties: {
              database: { $ref: '#/components/schemas/ComponentHealth' },
              acme: { $ref: '#/components/schemas/ComponentHealth' },
              cloudflare: { $ref: '#/components/schemas/ComponentHealth' },
              sharedCertificate: { $ref: '#/components/schemas/ComponentHealth' },
            },
          },
        },
      },
      ComponentHealth: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['ok', 'degraded', 'down'] },
          latencyMs: { type: 'integer' },
          error: { type: 'string', nullable: true },
        },
      },
      // Metrics
      Metrics: {
        type: 'object',
        properties: {
          process: { type: 'object' },
          database: { type: 'object' },
          timestamp: { type: 'string', format: 'date-time' },
        },
      },
      // Secret Rotation
      RotationResult: {
        type: 'object',
        properties: {
          success: { type: 'boolean' },
          rotated: { type: 'array', items: { type: 'string' } },
          errors: { type: 'array', items: { type: 'string' } },
        },
      },
      SecretHealth: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          agentSecrets: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                routerId: { type: 'string' },
                expiresAt: { type: 'string', format: 'date-time' },
                isExpired: { type: 'boolean' },
              },
            },
          },
          sessionSecretAgeDays: { type: 'integer' },
          recommendations: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
  paths: {
    '/health': {
      get: { summary: 'Detailed health check', responses: { '200': { description: 'Health status' } } },
    },
    '/health/ready': { get: { summary: 'Readiness probe', responses: { '200': { description: 'Ready' } } } },
    '/health/live': { get: { summary: 'Liveness probe', responses: { '200': { description: 'Alive' } } } },
    '/health/agent-cert': { get: { summary: 'Agent certificate health', responses: { '200': { description: 'Agent cert status' } } } },
    '/auth/login': { post: { summary: 'User login', responses: { '200': { description: 'Login successful' } } } },
    '/auth/logout': { post: { summary: 'User logout', responses: { '200': { description: 'Logged out' } } } },
    '/routers': {
      get: { summary: 'List all routers', responses: { '200': { description: 'Router list' } } },
      post: { summary: 'Create router', responses: { '201': { description: 'Router created' } } },
    },
    '/routers/{id}': {
      get: { summary: 'Get router', responses: { '200': { description: 'Router details' } } },
      patch: { summary: 'Update router', responses: { '200': { description: 'Router updated' } } },
      delete: { summary: 'Delete router', responses: { '200': { description: 'Router deleted' } } },
    },
    '/routers/{id}/scripts': { get: { summary: 'Generate RouterOS scripts', responses: { '200': { description: 'Scripts' } } } },
    '/routers/{id}/agent': { get: { summary: 'Get agent credentials', responses: { '200': { description: 'Agent credentials' } } } },
    '/routers/{id}/reset-serial': { post: { summary: 'Reset router serial', responses: { '200': { description: 'Serial reset' } } } },
    '/routers/{id}/issue': { post: { summary: 'Issue certificate for router', responses: { '200': { description: 'Certificate issued' } } } },
    '/certificates': {
      get: { summary: 'List certificates', responses: { '200': { description: 'Certificate list' } } },
      post: { summary: 'Create certificate record', responses: { '201': { description: 'Certificate created' } } },
    },
    '/certificates/{id}': {
      get: { summary: 'Get certificate', responses: { '200': { description: 'Certificate details' } } },
      patch: { summary: 'Update certificate', responses: { '200': { description: 'Certificate updated' } } },
      delete: { summary: 'Delete certificate', responses: { '200': { description: 'Certificate deleted' } } },
    },
    '/certificates/{id}/import': { post: { summary: 'Import certificate', responses: { '200': { description: 'Certificate imported' } } } },
    '/shared-certificate': { get: { summary: 'Get shared certificate status', responses: { '200': { description: 'Shared cert status' } } } },
    '/shared-certificate/issue': { post: { summary: 'Issue shared certificate', responses: { '200': { description: 'Issuance queued' } } } },
    '/shared-certificate/import': { post: { summary: 'Import shared certificate', responses: { '200': { description: 'Imported' } } } },
    '/shared-certificate/debug': { get: { summary: 'Debug shared certificate', responses: { '200': { description: 'Debug info' } } } },
    '/cloudflare/check': { get: { summary: 'Check DNS record', responses: { '200': { description: 'DNS record' } } } },
    '/cloudflare/ensure-a': { post: { summary: 'Ensure A record', responses: { '200': { description: 'Record ensured' } } } },
    '/cloudflare/audit': { get: { summary: 'Audit DNS', responses: { '200': { description: 'Audit result' } } } },
    '/cloudflare/repair': { post: { summary: 'Repair DNS', responses: { '200': { description: 'Repair result' } } } },
    '/settings': { get: { summary: 'Get settings', responses: { '200': { description: 'Settings' } } }, patch: { summary: 'Update settings', responses: { '200': { description: 'Settings updated' } } } },
    '/networks': { post: { summary: 'Create network', responses: { '201': { description: 'Network created' } } } },
    '/networks/{id}': { get: { summary: 'Get network', responses: { '200': { description: 'Network details' } } }, patch: { summary: 'Update network', responses: { '200': { description: 'Network updated' } } } },
    '/customers': { get: { summary: 'List customers', responses: { '200': { description: 'Customer list' } } }, post: { summary: 'Create customer', responses: { '201': { description: 'Customer created' } } } },
    '/customers/{id}': { patch: { summary: 'Update customer', responses: { '200': { description: 'Customer updated' } } }, delete: { summary: 'Delete customer', responses: { '200': { description: 'Customer deleted' } } } },
    '/metrics': { get: { summary: 'Prometheus metrics', responses: { '200': { description: 'Metrics' } } } },
    '/metrics/json': { get: { summary: 'JSON metrics', responses: { '200': { description: 'Metrics JSON' } } } },
    '/secrets/health': { get: { summary: 'Secret health check', responses: { '200': { description: 'Secret health' } } } },
    '/secrets/rotate/agent/{routerId}': { post: { summary: 'Rotate agent secret', responses: { '200': { description: 'Rotated' } } } },
    '/secrets/rotate/agent/all': { post: { summary: 'Rotate all agent secrets', responses: { '200': { description: 'All rotated' } } } },
    '/secrets/rotate/session': { post: { summary: 'Rotate session secret', responses: { '200': { description: 'Rotated (manual deploy)' } } } },
    '/secrets/rotate/master': { post: { summary: 'Rotate master key', responses: { '200': { description: 'Rotated (manual deploy)' } } } },
    '/secrets/rotate/cloudflare': { post: { summary: 'Rotate Cloudflare token', responses: { '200': { description: 'Rotated (manual deploy)' } } } },
    '/secrets/rotate/acme': { post: { summary: 'Rotate ACME account key', responses: { '200': { description: 'Rotated (manual)' } } } },
  },
  security: [{ bearerAuth: [] }, { cookieAuth: [] }],
};

router.get('/openapi.json', (_req, res) => {
  res.json(openApiSpec);
});

// Swagger UI endpoint (serves static HTML)
router.get('/docs', (_req, res) => {
  res.send(`
<!DOCTYPE html>
<html>
<head>
  <title>Cert Manager API Docs</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5.9.0/swagger-ui.css" />
  <style>body { margin: 0; padding: 0; }</style>
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5.9.0/swagger-ui-bundle.js"></script>
  <script>
    window.onload = () => {
      window.ui = SwaggerUIBundle({
        url: '/api/openapi.json',
        dom_id: '#swagger-ui',
        deepLinking: true,
        presets: [SwaggerUIBundle.presets.apis, SwaggerUIBundle.presets.standalone],
        layout: 'BaseLayout',
      });
    };
  </script>
</body>
</html>
  `);
});

export default router;