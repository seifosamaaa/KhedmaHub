# KhedmaHub

KhedmaHub is a full-stack **administrative dashboard for a service business**: it manages clients, craftsmen/providers, their identity documents, a services catalog, and the complete service-request lifecycle — with full **Arabic/English (RTL/LTR)** support.

It is a **portfolio project** built to demonstrate real, working full-stack engineering (authentication, authorization, relational data modeling, testing, and production hardening) to recruiters, HR professionals, and technical reviewers. It is **not** a commercial SaaS product.

> **Scope:** the product provides the **administrative dashboard only**. There is no public client-facing or provider-facing application (two earlier client/provider apps were removed from the product scope — their underlying database tables remain and are managed through the dashboard API).

---

## 1. Key features (verified against source code)

| Area | What works |
|---|---|
| Dashboard overview | Live record statistics across the business |
| Clients | CRUD with address records; delete-protection when live service requests exist |
| Providers (craftsmen) | Management, approve/reject, block/unblock, identity-document review records |
| Catalog | Craft categories, service categories, public services |
| Service requests | Create, full administrative edit, six-state workflow (`pending`, `accepted`, `rejected`, `awaiting_client_confirmation`, `completed`, `cancelled`), price offers, per-client/per-provider history, backend-generated immutable `KH-` order numbers |
| Users Management | Dashboard-account CRUD — **Admin-only** (the single permission difference between the two roles) |
| Authentication | Login, forgot-password OTP flow with resend cooldown and lockout, password policy (8–72 chars, complexity, common-password blocklist) |
| Authorization | Two roles (`admin`, `user`); Users Management is admin-only, enforced server-side and hidden client-side |
| Internationalization | English/Arabic with RTL/LTR layouts via `@ngx-translate` |
| Security | JWT (HS256) auth, bcrypt password hashing, global + auth-specific rate limiting, CORS allow-list, security headers, session revocation via `tokenVersion` (activates with its prepared migration), central error handler that never leaks internals |

## 2. Technology stack

| Layer | Technology |
|---|---|
| Frontend | Angular 21 (standalone components), TypeScript 5.9, Tailwind CSS 4, `@ngx-translate` 17, Vitest |
| Backend | Node.js (≥ 20), Express 5, Sequelize 6 (MySQL dialect), `mysql2`, `jsonwebtoken`, `bcryptjs`, `express-rate-limit` |
| Database | MySQL / MariaDB (Sequelize models + tracked `npm run db:migrate` runner; order-number and admin-rating-override migrations applied, two approval-gated SQL migrations) |
| CI | GitHub Actions — tests + production build + advisory `npm audit` (`.github/workflows/ci-tests.yml`) |

## 3. Architecture (high level)

```
Browser ──► Angular SPA (static build: dist/khedmahub-dashboard/browser)
                 │   same-origin /api
                 ▼
        Express 5 API  (/api/dashboard/*, JWT-protected)
                 │   Sequelize 6 (pool max 10)
                 ▼
             MySQL / MariaDB
```

- The API is a single process (`src/server.js`) with fail-fast environment validation, a `/health` endpoint that checks DB connectivity, and graceful shutdown.
- The dashboard talks to its own origin (`/api`) in both dev (Angular dev-server proxy) and production (reverse proxy) — no host is hardcoded and **no secrets are compiled into the frontend bundle**.
- Deployment target: a reverse proxy (nginx or a platform equivalent) serving the static SPA and proxying `/api` to the API process.

## 4. Repository structure

```
KhedmaHub/
├── README.md                         ← this file
├── khedmahub-backend/                Express 5 API
│   ├── README.md                     backend setup & conventions
│   ├── .env.example                  environment template (documented)
│   ├── migrations/                   SQL migrations (order-number + admin rating override applied via `npm run db:migrate`; two approval-gated)
│   ├── src/                          application code (apps/dashboard, middlewares, models…)
│   └── tests/                        integration test suite (real server + DB)
├── khedmahub-dashboard/              Angular 21 dashboard
│   ├── README.md                     dashboard setup, scripts, features
│   └── src/                          application code
├── docs/
│   ├── architecture/PRODUCTION-ENVIRONMENT.md       production environment specification
│   ├── database/DATABASE-MIGRATION-RUNBOOK.md       migration execution runbook
│   ├── database/MIGRATION-REVIEW.md                 in-depth migration safety review
│   ├── deployment/DEPLOYMENT-PLAN.md                hosting/deployment plan
│   ├── security/PHASE-5-SECURITY-AND-DEMO-ARCHITECTURE-REPORT.md   dependency security + auth architecture (historical)
│   ├── testing/PRODUCTION-SMOKE-TESTS.md            release smoke-test runbook
│   └── reports/PRODUCTION-READINESS-REPORT.md       historical engineering log (Phases 1–3)
└── .github/workflows/ci-tests.yml    CI (tests only — no deploy capability)
```

## 5. Local setup

**Prerequisites:** Node.js ≥ 20 (verified on 22.x), npm ≥ 10, and a local MySQL/MariaDB server.

### Backend (start first — the dashboard proxies to it)

```bash
cd khedmahub-backend
npm install
cp .env.example .env      # then fill in DB_* credentials + JWT_SECRET_DASHBOARD
npm run db:migrate        # create/upgrade schema (required before first start)
npm run dev               # nodemon → http://localhost:4000
```

`npm run db:migrate` creates the tables on a fresh database (create-only) or
applies pending reviewed migrations to an existing one — including the
`service_requests.orderNumber` column and its unique index. The server runs a
read-only preflight and fails with an actionable message if this step was
skipped. CI runs the same command before starting the backend.

The dev auto-seed (`AUTO_SEED=true`, ignored when `NODE_ENV=production`) creates one dashboard admin (from `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` in your local `.env`) and base catalog rows on first boot. Never commit the real `.env`.

### Dashboard

```bash
cd khedmahub-dashboard
npm install
npm start                 # http://localhost:4200 — /api is proxied to http://localhost:4000
```

### Environment configuration

- **Backend:** all configuration is environment-based — see `khedmahub-backend/.env.example` (every variable documented) and [`docs/architecture/PRODUCTION-ENVIRONMENT.md`](docs/architecture/PRODUCTION-ENVIRONMENT.md). Required at boot: `DB_NAME`, `DB_USER`, `JWT_SECRET_DASHBOARD` (≥ 24 chars in production). `CORS_ORIGINS` and `TRUST_PROXY=true` are required for production deployments behind a proxy.
- **Frontend:** two build-time config files only (`enviroment.ts` dev / `enviroment.prod.ts` production, swapped by `fileReplacements`); both use the same-origin `/api` base URL. No runtime env vars, no secrets in the bundle.

## 6. Commands (verified against package scripts)

| Where | Command | Effect |
|---|---|---|
| backend | `npm run dev` | nodemon dev server (port 4000) |
| backend | `npm run db:migrate` | create/upgrade schema via tracked, idempotent runner |
| backend | `npm start` | production start (`node src/server.js`) |
| backend | `npm test` | integration test suite against a real server + DB (incl. isolated migration tests) |
| backend | `npm run test:migration` | isolated active-migration tests (disposable DBs only) |
| dashboard | `npm start` | Angular dev server (port 4200, `/api` proxied) |
| dashboard | `npm run build` | production build → `dist/khedmahub-dashboard/browser` |
| dashboard | `npm test` | Vitest unit tests |
| dashboard | `npm run watch` | dev-config build in watch mode |

**Current test status:** backend suite 446/446 (fresh server per suite + isolated migration and real-rate-limit tests) · dashboard 19 files / 147 tests · production build green (pre-existing, non-blocking bundle-size warnings).

> The dashboard has **no e2e framework configured** — `ng e2e` from stock Angular scaffolding does not apply.

## 7. Security & engineering practices

- **Backend is the single source of truth** for auth and policy: password policy, OTP verification (server-authoritative, single-use reset tokens, generic anti-enumeration responses), and role checks all live server-side.
- **Fail-closed production posture:** production blocks OTP disclosure until an email provider is configured; auto-seed and `DB_SYNC_ALTER` are force-ignored in production; boot fails on missing/weak secrets.
- **Rate limiting:** global limiter (300 req/min) plus a strict auth limiter (30 attempts/10 min) on login/recovery routes.
- **Defense-in-depth deletes:** application-level pre-checks plus prepared FK-policy migration moving `ON DELETE CASCADE` → `RESTRICT` so business history can never be silently destroyed.
- **Testing without mocks:** the backend suite runs against a real server and real MySQL service (including a live-verified authorization matrix), with test-data cleanup verification.
- **Dependency hygiene:** `npm audit` advisory job in CI; production-scope audits run clean (see docs/security report).

## 8. Documentation

| Doc | Contents |
|---|---|
| [`docs/architecture/PRODUCTION-ENVIRONMENT.md`](docs/architecture/PRODUCTION-ENVIRONMENT.md) | Complete production environment spec (env vars, proxy, DB security, secrets) |
| [`docs/database/DATABASE-MIGRATION-RUNBOOK.md`](docs/database/DATABASE-MIGRATION-RUNBOOK.md) | Operational runbook for the active order-number and admin-rating-override migrations (via `npm run db:migrate`) and the two approval-gated migrations (backup → execute → verify → rollback) |
| [`docs/database/MIGRATION-REVIEW.md`](docs/database/MIGRATION-REVIEW.md) | In-depth safety review of both migrations |
| [`docs/deployment/DEPLOYMENT-PLAN.md`](docs/deployment/DEPLOYMENT-PLAN.md) | Deployment plan incl. the $0 free-tier hosting direction under evaluation |
| [`docs/security/PHASE-5-SECURITY-AND-DEMO-ARCHITECTURE-REPORT.md`](docs/security/PHASE-5-SECURITY-AND-DEMO-ARCHITECTURE-REPORT.md) | Dependency security remediation + historical Phase-5 architecture report |
| [`docs/testing/PRODUCTION-SMOKE-TESTS.md`](docs/testing/PRODUCTION-SMOKE-TESTS.md) | Release-day smoke-test runbook |
| [`docs/reports/PRODUCTION-READINESS-REPORT.md`](docs/reports/PRODUCTION-READINESS-REPORT.md) | Historical engineering log (architecture changes, auth fixes, test evidence — Phases 1–3) |

## 9. Implementation & deployment status

**Implemented and verified:**
- Dashboard (Angular 21) + API (Express 5) + MySQL data layer — all features above work end-to-end.
- Authentication, two-role authorization, password policy, OTP recovery flow, rate limiting, security headers, central error handling.
- Backend suite (446/446 — integration tests against a real server + DB, isolated migration tests, and a real auth-rate-limit regression), dashboard 147 tests, green production build, CI workflow (tests only; applies `npm run db:migrate` before starting the backend).
- Order-number schema fix: single named unique index, non-truncating backend-generated `KH-` references, tracked idempotent migration runner, and a read-only startup preflight.
- Review-first provider ratings: genuine reviews stay authoritative; the nullable admin override is a clearly labeled no-reviews fallback and never fabricates review rows.

**Prepared but not executed (awaiting owner approval):**
- Two SQL migrations (`tokenVersion` session-revocation column; FK delete-policy hardening) — reviewed and re-verified against the live schema, explicitly **not executed**.
- The active order-number and admin-rating-override migrations were applied to the developer database `dakrory_backend` after a verified full backup; no review data was altered.
- Email delivery (Resend) for the recovery flow — integration point documented; **not configured**; production recovery is blocked (fails closed) until then.

**Planned / evaluating (not deployed):**
- Public deployment of the dashboard (hosting stack under evaluation) — design notes in the Phase 5 report. The application currently runs locally only.

## 10. Known limitations

- **No public deployment** — the application currently runs locally or on infrastructure the owner provisions; nothing is publicly hosted yet.
- **Password recovery is not operational in production** — no email provider is configured; the OTP flow exists and is fully tested server-side, but delivery stays disabled (fail-closed) until an owner-approved provider is set up.
- **Two approval-gated migrations not applied** — session revocation and DB-level delete protection stay inactive; the order-number column/index and admin rating override are already applied to the developer DB.
- **No file uploads** — provider identity documents are stored as URL/path records; an upload mechanism is future work.
- **Admin dashboard only** — by design; there are no public client/provider applications.
- **Two approval-gated SQL migrations remain manual** — they are outside the tracked runner and executed only after owner approval via the documented runbook.
