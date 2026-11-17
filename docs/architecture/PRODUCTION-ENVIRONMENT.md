# KhedmaHub — Production Environment Specification

**Status: documentation only. Nothing in this document has been configured, deployed, or approved for execution. Values shown are formats/examples, never real secrets.**

This document defines the complete production environment for KhedmaHub (Dashboard-only): Angular SPA + Node.js/Express API + MySQL/MariaDB, behind a reverse proxy.

---

## 1. Components and runtime

| Component | Runtime | Start command | Notes |
|---|---|---|---|
| API | Node.js ≥ 20 LTS (verified on Node 22.18) | `node src/server.js` (`npm start`) via a process manager (systemd unit or pm2) | No `engines` field is pinned in `package.json` — recommend adding `"engines": { "node": ">=20" }` |
| Dashboard | Static files from `khedmahub-dashboard/dist/khedmahub-dashboard/browser` | served by nginx | SPA fallback to `index.html` required (client routing) |
| Database | MariaDB 10.4 / MySQL 8 compatible | — | Dev DB is MariaDB 10.4.32; migrations were written/verified against it |

## 2. Complete environment variable inventory (backend)

Source of truth: `khedmahub-backend/.env.example` + `grep process.env` across `src/`.

| Variable | Component | Required | Purpose | Example / Format | Production Notes |
|---|---|---|---|---|---|
| `NODE_ENV` | API | **Yes** | Enables production guards (JWT length, seed/sync suppression, error masking, CORS warning) | `production` | **Must** be `production`; several safety rails key off it |
| `PORT` | API | Yes | HTTP listen port | `4000` | Behind nginx, bind localhost only |
| `DB_HOST` | API | **Yes** | MySQL host | `127.0.0.1` | Use a private/internal host; never expose MySQL publicly |
| `DB_PORT` | API | Yes | MySQL port | `3306` | — |
| `DB_NAME` | API | **Yes** (fail-fast at boot) | Database name | `<database-name>` (dev value shown in `khedmahub-backend/.env.example`) | — |
| `DB_USER` | API | **Yes** (fail-fast at boot) | DB user | dedicated app user | **Must NOT be `root` in production** (dev uses root — see §4) |
| `DB_PASSWORD` | API | **Yes** | DB password | strong random | Set; never commit |
| `JWT_SECRET_DASHBOARD` | API | **Yes** (fail-fast; ≥24 chars enforced in production) | Signs/verifies dashboard JWTs | 48+ hex chars (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`) | Generate fresh for production; store in secret manager; never reuse the dev value |
| `JWT_EXPIRES_IN` | API | Recommended | Token TTL | `30d` dev; `7d` recommended for launch (tokenVersion revocation exists) | Only `JWT_SECRET_DASHBOARD` is required; client/provider secrets are dead (apps removed) |
| `JWT_SECRET_CLIENT` / `JWT_SECRET_PROVIDER` | API | **No — unused** | Legacy from removed apps | — | Omit from production env |
| `CORS_ORIGINS` | API | **Yes** | Exact dashboard origin(s), comma-separated | `https://dashboard.example.com` | **Fail-fast since Phase A (2026-11-14): production refuses to boot if unset, empty, or containing wildcard/non-http(s) origins** (`src/config/startupChecks.js`) |
| `TRUST_PROXY` | API | **Yes** (behind nginx) | Makes express-rate-limit and logging see real client IPs | `true` | Without it, all clients share the proxy IP and rate limiting misfires |
| `DB_SYNC_ALTER` | API | No | Dev schema drift tool | `false` | **Force-ignored in production**; leave unset |
| `AUTO_SEED` | API | No | Dev auto-seed of admin + catalog | `false` | **Force-ignored in production**; leave unset or `false` |
| `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` | API | No | Seed credentials (dev only) | — | Omit from production |
| `RESEND_API_KEY` | API | **Until email activated** | Resend API key for OTP delivery | `re_...` | Blocked: account + verified domain required first |
| `MAIL_FROM` | API | **Until email activated** | Verified sender | `KhedmaHub <no-reply@yourdomain.com>` | Domain must be verified in Resend (DNS) |
| `CLEANUP_BAD_SEED` | API | No | One-off dev seed cleanup | — | Omit from production |

**Frontend build-time configuration:** the Angular app has no runtime env vars. `src/app/core/config/enviroment.prod.ts` (swapped in by `angular.json` `fileReplacements`) sets `apiUrl: '/api'` — same-origin, no host hardcoded (verified: no `localhost` strings in the built bundle). The dashboard exposes **no secrets** in its bundle (no env vars are compiled into it at all).

**Names reviewed for consistency:** all env names are consistent; no duplicates, no conflicting aliases found. Unsafe defaults found: none that apply when `NODE_ENV=production` (open CORS and seed/sync are all production-guarded) — but the *absence* of required values is what must be controlled via the deployment checklist.

## 3. Reverse-proxy requirements (nginx reference shape)

- Terminate TLS (Let's Encrypt or platform cert); redirect 80 → 443.
- `location /api/` → `proxy_pass http://127.0.0.1:4000;` (keep `Host`, `X-Forwarded-For`, `X-Forwarded-Proto` headers).
- `location /` → dashboard static dir with `try_files $uri $uri/ /index.html;` (SPA fallback).
- Enable gzip/brotli for text assets; hashed filenames already allow immutable caching (`Cache-Control: public, max-age=31536000, immutable` for `*.js`/`*.css`, `no-cache` for `index.html`).
- Client body size: default 1m is aligned with the API's `express.json({ limit: "1mb" })`; there is **no file-upload endpoint** today (provider documents are URL/path records, not uploads — verified in code), so no multipart handling exists to configure.

## 4. Database security requirements

- **Dedicated least-privilege user** for the app: `SELECT, INSERT, UPDATE, DELETE` on the application schema only (`<database-name>`.*). The dev environment connects as `root@localhost` (verified via `SHOW GRANTS`) — this must not carry to production.
- **TLS:** dev connection uses no cipher (verified via `Ssl_cipher` = empty). If the app and DB are not on the same host, require TLS on the DB connection (MariaDB `REQUIRE SSL` + mysql2 `ssl` option — a code change, must be planned).
- Bind MySQL to localhost/private interface only; firewall the DB port.
- Connection pool is fixed at `max: 10` (`src/config/db.js`) — adequate for a small dashboard; monitor `Max_used_connections`.
- MariaDB 10.4 note: both prepared migrations were validated against this server version; verify `ALTER` behavior on the FK rebuild in a maintenance window (runbook: [`DATABASE-MIGRATION-RUNBOOK.md`](../database/DATABASE-MIGRATION-RUNBOOK.md)).

## 5. Secrets management

- `.env` files are gitignored in both packages (verified: `khedmahub-backend/.gitignore` lists `.env`; the dashboard has no `.env` at all). The **root** `.gitignore` (verified against the current file) covers `.env`/`.env.*` (with `!.env.example` kept tracked), `node_modules/`, `dist/`, coverage/`.angular/`, `*.log`, database dumps/backups (`*.dump`, `*.bak`, `*_backup_*.sql`, `*.sql.gz`), keys/certificates (`*.pem`, `*.key`, `*.pfx`, `*.p12`, `*.crt`), OS junk, and `ses_*.json` tooling artifacts. Migration SQL files in `khedmahub-backend/migrations/*.sql` remain deliberately tracked (documented in the file itself).
- Production secrets belong in the platform's secret store (systemd `EnvironmentFile=` with `chmod 600`, or a secrets manager). Never bake secrets into images, repos, or the Angular bundle.
- No hardcoded secrets were found in any source file or built bundle during this audit.
