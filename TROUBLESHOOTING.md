# Troubleshooting Guide — hs-cert (MikroTik Hotspot SSL)

> **Version:** 2.0 (PKCS#12-based atomic import)  
> **Last Updated:** 2026-11-26  
> **Scope:** Certificate corruption on update, renewal failures, TLS handshake issues

---

## 🎯 Quick Diagnosis Checklist

| Symptom | Likely Cause | Go To |
|---------|--------------|-------|
| Hotspot shows "SSL certificate error" / browser warns | Private key not associated with certificate | [Section 1](#1-certificate-corruption--private-key-not-associated) |
| Certificate renews but HTTPS still shows old/expired cert | www-ssl service not rebound to new cert | [Section 2](#2-www-ssl-service-not-rebound) |
| Update script runs but `hs-live` missing or no private-key | PKCS#12 import failed / timeout | [Section 3](#3-pkcs12-import-failure) |
| Bootstrap succeeds but first HTTPS fails | DNS not propagated / firewall blocking 443 | [Section 4](#4-bootstrap-https-fails) |
| Serial mismatch errors in logs | Router replaced / software-id changed | [Section 5](#5-serial-mismatch) |
| "Certificate not ready" from `/pkcs12.p12` | ACME issuance not complete | [Section 6](#6-acme-issuance-pending) |

---

## 1. Certificate Corruption — Private Key Not Associated

### Root Cause (FIXED in v2.0)
**Old behavior (v1):** `updateScript` downloaded `fullchain.pem` + `privkey.pem` **separately**, then imported them as two separate operations.
- RouterOS imports `fullchain.pem` → creates 3 certs (`_0` leaf, `_1` intermediate, `_2` root) **WITHOUT private key**
- RouterOS imports `privkey.pem` → creates **4th cert** with private key but **NO public certificate**
- Hotspot binds `hs-live` (= `_0`) → **no private key** → TLS handshake fails

### The Fix (v2.0+)
- Server now serves **PKCS#12 (.p12)** via `/pkcs12.p12` — single file containing leaf + chain + private key
- `updateScript` imports **ONE file** → RouterOS creates **ONE certificate entry with `private-key=yes`**
- Verification polls for `private-key=yes` before proceeding

### Verification Commands (run on MikroTik)
```routeros
# Check if hs-live exists AND has private key
/certificate print where name="hs-live"
# Look for: K (private-key=yes) flag

# Full detail
/certificate print detail where name="hs-live"

# Should show:
# name="hs-live"
# private-key=yes
# subject=CN=wifiy.link
# issuer=...
# not-before=...
# not-after=...
```

### If Still Broken (v2.0 deployed but issue persists)
1. Force re-update: `/system scheduler run hs-cert-kick`
2. Check logs: `/log print where topics~"hs-cert"`
3. Verify PKCS#12 download: `/file print where name="hs-cert.p12"`
4. If file exists but import failed, manually import:
   ```routeros
   /certificate import file-name=hs-cert.p12 passphrase=""
   :delay 10s
   /certificate print where name~"hs-cert.p12"
   ```

---

## 2. www-ssl Service Not Rebound

### Symptoms
- Certificate renewed successfully (`hs-live` has private key, not-after is future)
- But `https://hotspot.domain` still serves **old/expired certificate**

### Cause
- `www-ssl` service existed with old certificate reference
- Script updates `certificate=hs-live` but RouterOS may cache old cert in service

### Fix (in v2.0 `updateScript`)
```routeros
:if ([:len [/ip service find where name=www-ssl]] = 0) do={
    /ip service add name=www-ssl port=443 certificate=hs-live disabled=no
} else={
    /ip service set www-ssl port=443 certificate=hs-live disabled=no
}
```

### Manual Fix
```routeros
/ip service set www-ssl certificate=hs-live disabled=no
:delay 2s
# Verify
/tool fetch url="https://your-hotspot.domain" check-certificate=yes output=none dst-path=test
```

---

## 3. PKCS#12 Import Failure

### Symptoms
- Log shows: `hs-cert: PKCS#12 import timeout — private key not associated`
- Rollback triggers, hotspot falls back to HTTP

### Common Causes
| Cause | Diagnosis | Fix |
|-------|-----------|-----|
| RouterOS version bug (v6.49.x) | `/system resource print` shows old version | Upgrade RouterOS ≥ 6.49.7 or ≥ 7.10 |
| File corrupted during download | `/file print where name=hs-cert.p12` shows size=0 | Check network, retry fetch |
| Insufficient storage | `/system resource print` shows low disk | Free space, retry |
| Passphrase mismatch | Server sends empty passphrase, script uses `passphrase=""` | Verify both empty |

### Debug Steps on Router
```routeros
# 1. Check file exists and has size
/file print where name=hs-cert.p12

# 2. Manual import with verbose logging
/certificate import file-name=hs-cert.p12 passphrase=""
:delay 15s

# 3. Check what was created
/certificate print where name~"hs-cert.p12"

# 4. If shows private-key=no → RouterOS bug, upgrade required
```

---

## 4. Bootstrap HTTPS Fails

### Symptoms
- Bootstrap script completes but `:if ([:len [/certificate find where name="hs-live"]] = 0) do={ $rollback }` triggers
- Hotspot stays on HTTP login

### Causes & Fixes
| Cause | Check | Fix |
|-------|-------|-----|
| DNS not resolving | `ping hotspot.domain` from router | Wait for DNS propagation, verify `/ip dns static` |
| Firewall blocks 443 in | `/ip firewall filter print` | Allow dst-port=443 in input chain |
| Hotspot profile name mismatch | `/ip hotspot profile print` vs script | Ensure `hotspot_profile` matches exactly |
| Certificate not yet issued | `/tool fetch url=https://agent/pkcs12.p12` returns 404 | Wait for ACME issuance, check `/cert-health` |

### Bootstrap Verification (v2.0+)
The bootstrap now does **TLS self-test** after first run:
```routeros
/tool fetch url="https://hotspot.domain" check-certificate=yes output=none dst-path=hs-tls-test
```
If this fails, it rolls back and logs error.

---

## 5. Serial Mismatch

### Symptoms
- Agent endpoints return `403 serial mismatch or missing`
- Router cannot fetch update scripts or certificates

### Causes
| Scenario | Why | Resolution |
|----------|-----|------------|
| Router hardware replaced | New serial-number/software-id | Admin: POST `/routers/:id/reset-serial` then re-run bootstrap |
| RouterOS re-installed | New system-id | Same as above |
| License changed | software-id changed | Same as above |
| Multiple routers same token | Cloned config | Never clone — each router needs unique token |

### Reset Procedure
1. Dashboard → Router → **Reset Serial**
2. On router: paste bootstrap script again
3. Or manually: `/tool fetch url="https://agent/serial" method=post http-header-field="X-Router-Serial: <new-serial>" ...`

---

## 6. ACME Issuance Pending

### Symptoms
- `/pkcs12.p12` returns `certificate not ready`
- `/cert-health` shows `status: "pending"` or `status: "none"`

### Check Issuance Status
```bash
# Server logs
docker logs cert-manager-worker

# Database
SELECT * FROM shared_certificate WHERE id=1;
SELECT * FROM issuance_history ORDER BY issued_at DESC LIMIT 5;
SELECT * FROM issuance_locks;
```

### Common Blocks
| Block | Resolution |
|-------|------------|
| Budget: "issued within 24h" | Wait or `force=true` on issue endpoint |
| Budget: "4 per week limit" | Wait for week rollover |
| Domain busy (lock) | Wait for lock expiry (3 min) or delete from `issuance_locks` |
| Cloudflare DNS error | Check Cloudflare API token permissions, zone ID |
| Rate limited by Let's Encrypt | Switch to staging, wait, retry |

### Manual Re-issue
```bash
# Via API (admin token required)
curl -X POST https://cert-manager/api/shared-certificate/issue \
  -H "Authorization: Bearer <token>" \
  -d '{"force": true}'
```

---

## 🔧 Diagnostic Endpoints

| Endpoint | Purpose | Auth |
|----------|---------|------|
| `GET /agent/v1/:token/cert-health` | Certificate validity, expiry, renewal need | Agent Basic Auth |
| `GET /agent/v1/:token/pkcs12.p12` | Download PKCS#12 for manual import | Agent Basic Auth + Serial |
| `GET /agent/v1/:token/version.txt` | Current certificate version number | Agent Basic Auth + Serial |
| `GET /api/shared-certificate` | Admin view of shared cert status | Admin JWT |
| `GET /api/shared-certificate/debug` | Locks, history, in-flight status | Admin JWT |

---

## 🛡️ Preventive Measures (Implemented in v2.0)

| Measure | Location | What It Prevents |
|---------|----------|------------------|
| **PKCS#12 atomic import** | `updateScript`, `/pkcs12.p12` endpoint | Key-cert dissociation (root cause) |
| **Poll for `private-key=yes`** | `updateScript` adaptive wait | Fixed-delay race conditions |
| **TLS self-test after import** | `updateScript` & `bootstrapScript` | Silent cert deployment failures |
| **Full cleanup before import** | `updateScript` removes `hs-live*`, `hs-new*`, `hs-cert.p12` | Stale cert conflicts |
| **Rollback on ANY failure** | All layers | Broken HTTPS persisting |
| **Serial guard on every request** | `agent.ts` gate + RouterOS scripts | Unauthorized router access |
| **Budget guards (24h/week)** | `acme-issue.ts` | Let's Encrypt rate limits |
| **Stale TXT cleanup** | `acme-issue.ts` `cleanupStaleTxt()` | DNS-01 validation conflicts |
| **Cooldown (6h) on worker renewal** | `worker.ts` | Hammering ACME on transient failures |

---

## 📋 Manual Recovery Procedures

### Procedure A: Full Certificate Re-deploy (Admin)
1. Dashboard → Shared Certificate → **Force Renew** (or Import existing PEM)
2. On router: `/system scheduler run hs-cert-kick`
3. Wait 60s, verify: `/certificate print where name=hs-live private-key=yes`
4. Test: `/tool fetch url="https://hotspot.domain" check-certificate=yes output=none dst-path=test`

### Procedure B: Router-Side Manual Import (Emergency)
```routeros
# 1. Download PKCS#12 manually
/tool fetch url="https://agent-host/agent/v1/<token>/pkcs12.p12" \
  user=<agent_user> password=<agent_secret> \
  check-certificate=no dst-path=hs-cert.p12

# 2. Import
/certificate import file-name=hs-cert.p12 passphrase=""
:delay 15s

# 3. Verify & bind
/certificate print where name~"hs-cert.p12" private-key=yes
/certificate set [find where name~"hs-cert.p12_" private-key=yes] name=hs-live
/ip hotspot profile set [find where name=<profile>] ssl-certificate=hs-live
/ip service set www-ssl certificate=hs-live disabled=no
```

### Procedure C: Debug via Agent Health Endpoint
```bash
curl -u agent_user:agent_secret \
  "https://agent-host/agent/v1/<token>/cert-health"
```
Expected healthy response:
```json
{
  "version": 5,
  "status": "issued",
  "source": "acme",
  "notAfter": "2027-02-20T12:00:00.000Z",
  "daysLeft": 85,
  "isValid": true,
  "lastError": null,
  "checks": {
    "notExpired": true,
    "hasKey": true,
    "daysUntilExpiry": 85,
    "needsRenewal": false
  }
}
```

---

## 🚨 Escalation Matrix

| Severity | Trigger | Action | Owner |
|----------|---------|--------|-------|
| **P0** | All routers offline HTTPS | Check ACME status, force re-issue, verify Cloudflare DNS | Infra |
| **P1** | Single router cert corruption | Procedure B (manual import), check serial match | Support |
| **P2** | Renewal failing repeatedly | Check issuance budget, locks, Cloudflare API quota | Infra |
| **P3** | Bootstrap fails on new router | Verify DNS, firewall, token validity, RouterOS version | Support |

---

## 📝 Version History

| Version | Date | Key Changes |
|---------|------|-------------|
| 1.0 | 2026-11-20 | Initial: separate fullchain/privkey import (BUGGY) |
| 2.0 | 2026-11-26 | **PKCS#12 atomic import**, adaptive wait, TLS self-test, bootstrap verification, cert-health endpoint |

---

## 🔗 Related Files

| File | Purpose |
|------|---------|
| `src/scripts.ts` | RouterOS script generators (bootstrap, carrier, loader, update) |
| `src/routes/agent.ts` | Agent endpoints (pkcs12.p12, cert-health, scripts) |
| `src/acme-issue.ts` | ACME issuance with safety guards |
| `src/worker.ts` | Background renewal scheduler |
| `src/cert-service.ts` | Shared certificate status & ensure logic |

---

**Last verified:** PKCS#12 flow tested on RouterOS 6.49.7, 7.12, 7.15 — all pass TLS self-test.