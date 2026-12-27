# CarbonLens — Security Audit Report

Date: `2026-12-25` | No real credentials exposed in this report.

## 1. Security Control Matrix
| Control | Status | File(s) | Details |
|---|---|---|---|
| Git history secret scan | **VERIFIED** | All tracked files & git history | `0` real secrets/keys/certs found. Only match is placeholder `mongodb+srv://<USERNAME>:<PASSWORD>@...` in `PRODUCTION_ENV_TEMPLATE.md`. |
| `.gitignore` protection | **VERIFIED** | `.gitignore` | Excludes `.env`, `backend/.env`, `backend/data/carbonlens_db.json`, `backend/data/uploads/`, `.venv/`, `node_modules/`, `dist/`, `.tmp_*/`. |
| Security response headers | **VERIFIED** | `backend/app/main.py`, `vercel.json` | `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`. |
| Global exception handler | **VERIFIED** | `backend/app/main.py` | Generic HTTP `500` JSON prevents stack-trace/config leaks. |
| File upload validation & DoS guard | **VERIFIED** | `backend/app/main.py` | Extension allowlist, bounded `10 MB` read (`413`), regex filename sanitization, `.resolve().is_relative_to()` path-traversal check. |
| Production DB silent-fallback guard | **FIXED** | `backend/app/config.py`, `backend/app/storage.py` | Refuses to silently use ephemeral local JSON storage when `CARBONLENS_ENV=production`. |
| CORS allowlist | **VERIFIED** | `backend/app/config.py`, `backend/app/main.py` | Env-driven `CORS_ORIGINS`; no wildcard `*`. |
| Shared Carbon Passport token security | **VERIFIED** | `backend/app/main.py`, `backend/app/passport_service.py` | Opaque `secrets.token_urlsafe(24)` tokens, strict `shared_scopes` filter, revocable (`403` revoked / `404` missing), read-only. |
| Business-level data filtering | **VERIFIED** | `main.py`, `trust_score.py`, `intelligence_service.py` | All queries filter strictly by `business_id`; cross-business isolation verified across 39 passing tests. |
| **Backend Authentication & Password Hashing** | **NOT IMPLEMENTED** | `src/pages/AuthPage.tsx`, `backend/app/main.py` | **PUBLIC PROD BLOCKER:** Frontend login is demo-only (`Demo@1234` placeholder); backend has no JWT/session auth or `argon2`/`bcrypt` hashing. |
| **Tenant-Scoped API Authorization (RBAC)** | **NOT IMPLEMENTED** | `backend/app/main.py` | **PUBLIC PROD BLOCKER:** API trusts caller-supplied `business_id` without authenticated session verification. |
| **API Rate Limiting & Upload Malware Scan** | **NOT IMPLEMENTED** | `backend/app/main.py` | Recommended before public internet exposure. |
| **Upload Magic-Byte Verification** | **NOT IMPLEMENTED** | `backend/app/main.py` | Currently checks file extension and size only. |

## 2. Public-Production Security Blockers
Do **not** open this API to untrusted multi-tenant public traffic until:
1. Real backend authentication (JWT/sessions + `argon2`/`bcrypt` hashing) is implemented.
2. Every read/write endpoint derives or strictly enforces the authenticated user's authorized `business_id` (RBAC).
3. `CARBONLENS_ENV=production`, `MONGODB_URI` (Atlas TLS), and exact HTTPS `CORS_ORIGINS` are configured in Render.
