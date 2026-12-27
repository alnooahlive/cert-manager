# Cert Manager — Mikrotik Hotspot SSL Certificate Manager

**Version:** 2.0.0  
**Status:** Production Ready  
**License:** Private

A professional-grade SSL certificate management system for Mikrotik Hotspot deployments using Let's Encrypt (ACME) via Cloudflare DNS-01 challenge. Features shared certificate architecture, atomic PKCS#12 imports, multi-layer RouterOS scripts, and comprehensive observability.

---

## 🏗️ Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                      CERT MANAGER v2.0                          │
├─────────────────────────────────────────────────────────────────┤
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐  │
│  │   API       │  │   Worker    │  │   Agent Endpoints       │  │
│  │   (Express) │  │   (Cron)    │  │   (/agent/v1/:token/*)  │  │
│  └──────┬──────┘  └──────┬──────┘  └───────────┬─────────────┘  │
│         │                │                     │                │
│         └────────────────┼─────────────────────┘                │
│                          ▼                                       │
│              ┌───────────────────────┐                           │
│              │   PostgreSQL Database │                           │
│              │   (Shared Cert +      │                           │
│              │    Routers + Audit)   │                           │
│              └───────────┬───────────┘                           │
│                          │                                       │
│         ┌────────────────┼────────────────┐                      │
│         ▼                ▼                ▼                      │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐              │
│  │  Cloudflare │  │    ACME     │  │   RouterOS  │              │
│  │    DNS API  │  │  (Let's     │  │   Devices   │              │
│  │             │  │   Encrypt)  │  │             │              │
│  └─────────────┘  └─────────────┘  └─────────────┘              │
└─────────────────────────────────────────────────────────────────┘
```

---

## ✨ Key Features

| Feature | Description |
|---------|-------------|
| **Shared Certificate** | Single certificate covers `wifiy.link` + `*.wifiy.link` — no per-router issuance |
| **PKCS#12 Atomic Import** | RouterOS imports cert + chain + private key in ONE operation — eliminates key dissociation bugs |
| **Multi-Layer RouterOS Scripts** | Carrier → Loader → Update chain with serial locking, rollback, and TLS self-test |
| **ACME Safety Guards** | Budget limits (24h/week), cooldowns, stale TXT cleanup, domain locks |
| **Structured Logging** | Pino-based with request IDs, redaction, and domain-specific loggers |
| **Rate Limiting** | Adaptive per-endpoint limits (auth, API, cert ops, Cloudflare, agent) |
| **Input Validation** | Zod schemas on all endpoints with detailed error messages |
| **Health Checks** | Detailed `/health` with component status (DB, ACME, Cloudflare, Cert) |
| **Metrics** | Prometheus-compatible `/api/metrics` + JSON `/api/metrics/json` |
| **OpenAPI Docs** | Swagger UI at `/api/docs`, spec at `/api/openapi.json` |
| **Secret Rotation** | Agent, session, master key, Cloudflare, ACME rotation endpoints |
| **CI/CD Pipeline** | GitHub Actions with lint, type-check, unit/integration tests, security scan |

---

## 🚀 Quick Start

### Prerequisites

- Node.js 22+
- PostgreSQL 16+
- Cloudflare account with API token (DNS edit permissions)
- Let's Encrypt account (staging for testing)

### Environment Variables

```bash
# Server
NODE_ENV=production
PORT=3000
LOG_LEVEL=info
CORS_ORIGIN=https://your-domain.com

# Database
DATABASE_URL=postgresql://user:pass@host:5432/db

# Auth
SESSION_SECRET=32-byte-base64-secret-min-32-chars
ADMIN_EMAIL=admin@your-domain.com
ADMIN_PASSWORD=SecurePass123!
MASTER_KEY=32-byte-base64-for-encryption

# ACME / Let's Encrypt
ACME_ENV=production          # staging for testing
ACME_EMAIL=acme@your-domain.com

# Agent
AGENT_HOST=hotspotmikrotik.your-domain.com

# Cloudflare
CLOUDFLARE_API_TOKEN=your-cloudflare-api-token
CLOUDFLARE_ZONE_ID=your-zone-id
CLOUDFLARE_PROXIED=true

# Origin
ORIGIN_IP=your-server-ip
TZ=UTC
```

### Development

```bash
# Install dependencies
npm ci

# Start dev server with hot reload
docker-compose -f docker-compose.yml -f docker-compose.override.yml up

# Or run directly
npm run dev

# Run worker
npm run worker

# Run migrations
npm run migrate
```

### Production Deployment

```bash
# Build
npm run build

# Build Docker image
docker build -t cert-manager:latest .

# Deploy with docker-compose
docker-compose up -d

# Or deploy to Coolify
# 1. Connect repository
# 2. Set environment variables
# 3. Deploy
```

---

## 📡 API Endpoints

### Admin API (`/api`)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/health` | Detailed health check |
| `GET` | `/health/ready` | Readiness probe |
| `GET` | `/health/live` | Liveness probe |
| `GET` | `/health/agent-cert` | Agent certificate status |
| `POST` | `/auth/login` | User login |
| `POST` | `/auth/logout` | User logout |
| `GET` | `/routers` | List all routers |
| `POST` | `/routers` | Create router |
| `GET` | `/routers/:id` | Get router |
| `PATCH` | `/routers/:id` | Update router |
| `DELETE` | `/routers/:id` | Delete router |
| `GET` | `/routers/:id/scripts` | Generate RouterOS scripts |
| `GET` | `/routers/:id/agent` | Get agent credentials |
| `POST` | `/routers/:id/reset-serial` | Reset router serial |
| `POST` | `/routers/:id/issue` | Issue certificate |
| `GET` | `/certificates` | List certificates |
| `POST` | `/certificates` | Create certificate record |
| `GET` | `/certificates/:id` | Get certificate |
| `PATCH` | `/certificates/:id` | Update certificate |
| `DELETE` | `/certificates/:id` | Delete certificate |
| `POST` | `/certificates/:id/import` | Import certificate |
| `GET` | `/shared-certificate` | Shared cert status |
| `POST` | `/shared-certificate/issue` | Issue shared cert |
| `POST` | `/shared-certificate/import` | Import shared cert |
| `GET` | `/shared-certificate/debug` | Debug info |
| `GET` | `/cloudflare/audit` | DNS audit |
| `POST` | `/cloudflare/repair` | DNS repair |
| `GET` | `/settings` | Get settings |
| `PATCH` | `/settings` | Update settings |
| `POST` | `/networks` | Create network |
| `GET` | `/networks/:id` | Get network |
| `PATCH` | `/networks/:id` | Update network |
| `GET` | `/customers` | List customers |
| `POST` | `/customers` | Create customer |
| `PATCH` | `/customers/:id` | Update customer |
| `DELETE` | `/customers/:id` | Delete customer |
| `GET` | `/metrics` | Prometheus metrics |
| `GET` | `/metrics/json` | JSON metrics |
| `GET` | `/secrets/health` | Secret health check |
| `POST` | `/secrets/rotate/agent/:routerId` | Rotate agent secret |
| `POST` | `/secrets/rotate/agent/all` | Rotate all agent secrets |
| `POST` | `/secrets/rotate/session` | Rotate session secret |
| `POST` | `/secrets/rotate/master` | Rotate master key |
| `POST` | `/secrets/rotate/cloudflare` | Rotate Cloudflare token |
| `POST` | `/secrets/rotate/acme` | Rotate ACME account key |

### Agent API (`/agent/v1/:token/`)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `version.txt` | Current cert version |
| `GET` | `fullchain.pem` | Certificate chain |
| `GET` | `privkey.pem` | Private key |
| `GET` | `pkcs12.p12` | **PKCS#12 (cert+key+chain)** |
| `GET` | `cert-health` | Certificate health |
| `GET` | `update.rsc` | Update script (Layer 3) |
| `GET` | `loader.rsc` | Loader script (Layer 2) |
| `GET` | `carrier.rsc` | Carrier script (Layer 1) |
| `GET` | `bootstrap.rsc` | Bootstrap script |
| `POST` | `serial` | Register serial |
| `GET` | `ack` | Acknowledgment |

### Documentation

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/docs` | Swagger UI |
| `GET` | `/api/openapi.json` | OpenAPI 3.0 spec |

---

## 🔧 RouterOS Deployment

### 1. Get Bootstrap Script

```bash
# Via API
curl -H "Authorization: Bearer <token>" \
  https://cert-manager/api/routers/<router-id>/scripts

# Or from dashboard → Router → Scripts → "All-in-one"
```

### 2. Paste into Mikrotik Terminal

```routeros
# The bootstrap script handles everything:
# 1. DNS static entry
# 2. Serial detection & registration
# 3. Carrier installation (hidden file)
# 4. Scheduler setup (4-hour interval)
# 5. First certificate fetch & TLS verification
# 6. Rollback on any failure
```

### 3. Verify Installation

```routeros
# Check certificate
/certificate print where name=hs-live

# Should show: K (private-key=yes), valid dates

# Test TLS
/tool fetch url="https://your-hotspot.domain" check-certificate=yes output=none

# Check scheduler
/system scheduler print where name=hs-cert-kick
```

### 4. Scheduler (Auto-Renewal)

The bootstrap installs a hidden scheduler running every 4 hours:
- Fetches carrier → loader → update script
- Downloads new PKCS#12 if version changed
- Imports atomically, verifies TLS
- Rollback on any failure

---

## 🛡️ Security Features

| Layer | Implementation |
|-------|---------------|
| **Transport** | HTTPS only, HSTS, secure cookies |
| **Headers** | Helmet: CSP, HSTS, X-Frame-Options, Referrer-Policy, etc. |
| **Rate Limiting** | Per-endpoint adaptive limits (10-120 req/min) |
| **Auth** | JWT (admin) + Basic/Serial (agent) |
| **Validation** | Zod schemas on all inputs |
| **Logging** | Structured, redacted, request-ID correlated |
| **Secrets** | Env-only, rotation endpoints, audit logging |
| **Database** | Parameterized queries, UUIDs, CASCADE deletes |
| **ACME** | Budget guards, locks, cooldowns, TXT cleanup |

---

## 📊 Monitoring & Observability

### Health Checks

```bash
# Detailed component health
curl https://cert-manager/health

# Readiness (K8s/Coolify)
curl https://cert-manager/health/ready

# Liveness
curl https://cert-manager/health/live
```

### Metrics (Prometheus)

```bash
# Prometheus format
curl https://cert-manager/api/metrics

# JSON format
curl https://cert-manager/api/metrics/json
```

### Logs

```bash
# Structured JSON logs (production)
docker logs cert-manager-app | jq .

# Pretty logs (development)
npm run dev
```

### Secret Health

```bash
curl -H "Authorization: Bearer <token>" \
  https://cert-manager/api/secrets/health
```

---

## 🧪 Testing

```bash
# Unit tests
npm test

# Unit tests with coverage
npm run test:coverage

# Watch mode
npm run test:watch

# Integration tests (requires Postgres)
npm run test:integration

# Lint
npm run lint

# Format check
npm run format:check

# Format fix
npm run format
```

---

## 📁 Project Structure

```
src/
├── index.ts                 # App entry point
├── server.ts                # Express setup, middleware
├── logger.ts                # Pino logger with redaction
├── config/
│   ├── env.ts               # Zod-validated environment
│   └── index.ts             # Domain config (BASE_DOMAIN, etc.)
├── db.ts                    # PostgreSQL pool
├── migration-runner.ts      # Migration system
├── middleware/
│   ├── request-id.ts        # Request ID propagation
│   ├── rate-limit.ts        # Adaptive rate limiting
│   └── validation.ts        # Zod validation middleware
├── routes/
│   ├── health.ts            # Health checks
│   ├── auth.ts              # Login/logout
│   ├── routers.ts           # Router CRUD + scripts
│   ├── networks.ts          # Network (owner+router) CRUD
│   ├── customers.ts         # Customer CRUD
│   ├── certificates.ts      # Certificate CRUD
│   ├── shared-certificate.ts # Shared cert management
│   ├── cloudflare.ts        # DNS audit/repair
│   ├── settings.ts          # Settings
│   ├── agent.ts             # Agent endpoints
│   ├── metrics.ts           # Prometheus metrics
│   ├── secrets.ts           # Secret rotation
│   └── openapi.ts           # OpenAPI/Swagger
├── scripts.ts               # RouterOS script generators
├── acme-issue.ts            # ACME issuance with guards
├── cert-service.ts          # Shared cert status
├── cert-monitor.ts          # Agent cert monitoring
├── worker.ts                # Background renewal worker
├── cloudflare.ts            # Cloudflare DNS API
├── auth.ts                  # JWT/password utilities
├── acme.ts                  # ACME helpers
├── utils/
│   └── secret-rotation.ts   # Secret rotation logic
└── test/
    ├── setup.ts             # Unit test setup
    └── setup.integration.ts # Integration test setup

migrations/
├── 001_init.sql             # Core tables
├── 002_network_fields.sql
├── 003_customers.sql
├── 004_disable_renew.sql
├── 005_main_domain.sql
├── 006_serial_number.sql
├── 007_precautions.sql
├── 008_cert_reuse_and_locks.sql
├── 009_single_domain.sql
├── 010_shared_certificate.sql
└── 011_issuance_safety.sql

public/
├── dashboard.html           # Admin dashboard
└── login.html               # Login page
```

---

## 🔄 Secret Rotation Guide

### Agent Secret (Per Router)

```bash
curl -X POST -H "Authorization: Bearer <token>" \
  https://cert-manager/api/secrets/rotate/agent/<router-id>
```

### All Agent Secrets (Emergency)

```bash
curl -X POST -H "Authorization: Bearer <token>" \
  https://cert-manager/api/secrets/rotate/agent/all
```

### Session Secret (Requires Redeploy)

```bash
curl -X POST -H "Authorization: Bearer <token>" \
  https://cert-manager/api/secrets/rotate/session
# 1. Copy new secret from response
# 2. Update SESSION_SECRET in Coolify
# 3. Restart app
```

### Master Key (Requires Re-encryption)

```bash
curl -X POST -H "Authorization: Bearer <token>" \
  https://cert-manager/api/secrets/rotate/master
# 1. Update MASTER_KEY in Coolify
# 2. Re-encrypt all encrypted data
# 3. Restart app
```

### Cloudflare Token

```bash
curl -X POST -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"token": "new-cf-token", "zoneId": "optional-new-zone"}' \
  https://cert-manager/api/secrets/rotate/cloudflare
# 1. Update CLOUDFLARE_API_TOKEN in Coolify
# 2. Restart app
```

---

## 🐛 Troubleshooting

### Certificate Not Issuing

1. Check `/api/shared-certificate/debug` for locks, history, errors
2. Verify Cloudflare API token has DNS edit permissions
3. Check ACME budget (24h/week limits)
4. Check worker logs: `docker logs cert-manager-worker`

### Router Can't Fetch Certificate

1. Verify serial matches: `/api/routers/:id/agent` vs router
2. Check agent endpoints: `/agent/v1/:token/cert-health`
3. Verify DNS: `/api/cloudflare/audit`
4. Check firewall allows 443 to agent host

### TLS Handshake Fails

1. Verify `hs-live` has `private-key=yes`: `/certificate print where name=hs-live`
2. Check www-ssl service bound to `hs-live`: `/ip service print where name=www-ssl`
3. Run verify script: `/import "https://agent/agent/v1/:token/verify.rsc"`

### Rate Limited

1. Check `/health` for rate limit headers
2. Adjust limits in `src/middleware/rate-limit.ts`
3. Check Cloudflare API quota

---

## 📝 Changelog

### v2.0.0 (2026-11-26) — Professional Release

- **Security**: Full Helmet CSP, adaptive rate limiting, Zod validation, structured logging
- **Certificate**: PKCS#12 atomic import fixes key dissociation bug
- **RouterOS**: Multi-layer scripts with serial lock, rollback, TLS self-test
- **Observability**: Detailed health checks, Prometheus metrics, OpenAPI docs
- **Operations**: Secret rotation endpoints, secret health monitoring
- **Quality**: Unit/integration tests, CI/CD pipeline, ESLint/Prettier
- **Architecture**: Zod-env config, request-ID middleware, audit logging

### v1.x — Legacy

- Separate fullchain/privkey import (buggy)
- Basic Express API
- No validation, rate limiting, or observability

---

## 🤝 Contributing

1. Fork repository
2. Create feature branch
3. Run `npm run lint` and `npm test`
4. Submit PR with description

---

## 📄 License

Private — Fiber Tech. All rights reserved.

---

## 📞 Support

- **Issues**: GitHub Issues
- **Email**: admin@alnooah.pro
- **Documentation**: `/api/docs` (Swagger UI)