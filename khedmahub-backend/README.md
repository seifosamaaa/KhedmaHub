# KhedmaHub Backend

Express 5 + Sequelize (MySQL) API for the Admin Dashboard:

- `/api/dashboard/*` — all routes (JWT: `JWT_SECRET_DASHBOARD`)

> NOTE (scope change): the Client App and Provider App were removed from the
> product. Their database tables remain and are managed through /api/dashboard.
## Setup

```bash
npm install
cp .env.example .env   # then fill in DB credentials + JWT secrets
npm run db:migrate     # create/upgrade schema (required before first start)
npm run dev            # nodemon, uses .env
npm start              # production start
```

The dev auto-seed (`AUTO_SEED=true`, ignored when `NODE_ENV=production`) creates
one dashboard admin and base catalog rows on first boot.

## Database migrations

Run `npm run db:migrate` before starting the server (locally and in CI). It:

1. Creates a `schema_migrations` tracking table (idempotent).
2. On a **fresh** database, creates all tables from the Sequelize models
   (create-only — no `sync({ alter })`), then applies the migration.
3. On an **existing** database, applies only reviewed SQL migrations that are
   not yet recorded; the column is added before its unique index.
4. Verifies the `service_requests.orderNumber` column and its unique index and
   the `providers.adminRatingOverride` column.

Only the two active migrations (order-number and admin rating override) are auto-applied. The older
`tokenVersion` and FK-policy files remain approval-gated and are never applied
by this command. See [`docs/database/DATABASE-MIGRATION-RUNBOOK.md`](../docs/database/DATABASE-MIGRATION-RUNBOOK.md)
for backups, verification queries, and recovery.

Startup runs a **read-only schema preflight** (`src/config/schemaPreflight.js`).
If `orderNumber` or the unique index is missing, the server exits with an
actionable message telling you to run `npm run db:migrate` instead of failing
with a raw Sequelize index error. `DB_SYNC_ALTER` is **not** a workaround — it
can create a second unique key. Migrations are never applied automatically by
`npm run dev` / `npm start`.

## Health

`GET /health` → `{ ok, db }` (503 when the database is unreachable).

## Testing

`npm test` runs `scripts/test-all.cjs`. It starts a fresh API server for each
integration suite and stops it afterwards, so the in-memory auth limiter
(30 requests / 10 minutes per IP) cannot leak between suites. No test-only
rate-limit branch exists; `tests/auth-rate-limit.test.cjs` starts its own server
and verifies the real 30-request ceiling and 429 response.

Always point tests at a disposable database via `DB_NAME`. The runner uses port
`4000` by default; set `TEST_PORT` if that port is occupied. CI and local runs
use the same `npm test` command after `npm run db:migrate`.

## Conventions

- Auth middleware per app: `src/middlewares/require*Auth.js`; role checks via
  `requireDashboardRole(["admin"])` (role is read from the signed JWT).
- Central error handling in `src/middlewares/errorHandler.js` — clients never
  receive stack traces or raw Sequelize errors.
- Strict rate limiting on auth-sensitive routes (`authRateLimiter`), a global
  limiter in `src/app.js`.
- Schema changes: use `npm run db:migrate` (tracked, idempotent). In development
  `DB_SYNC_ALTER=true` may reconcile unrelated model drift, but it must not be
  used to add the order-number column/index; production force-ignores `alter`.
- Uploaded media (ID documents, avatars) are stored as URLs supplied by the
  dashboard; validate them at the upload source before storing.

## Security notes for deployment

- Set `CORS_ORIGINS` to the exact dashboard/app origins.
- Set `TRUST_PROXY=true` behind a reverse proxy.
- Use short `JWT_EXPIRES_IN` for the dashboard and rotate secrets if leaked.
- Only `JWT_SECRET_DASHBOARD` is required; it must be at least 24 chars in
  production (boot fails otherwise).
