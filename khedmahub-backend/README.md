# KhedmaHub Backend

Express 5 + Sequelize (MySQL) API for the Admin Dashboard:

- `/api/dashboard/*` — all routes (JWT: `JWT_SECRET_DASHBOARD`)

> NOTE (scope change): the Client App and Provider App were removed from the
> product. Their database tables remain and are managed through /api/dashboard.
## Setup

```bash
npm install
cp .env.example .env   # then fill in DB credentials + JWT secrets
npm run dev            # nodemon, uses .env
npm start              # production start
```

The dev auto-seed (`AUTO_SEED=true`, ignored when `NODE_ENV=production`) creates
one dashboard admin and base catalog rows on first boot.

## Health

`GET /health` â†’ `{ ok, db }` (503 when the database is unreachable).

## Conventions

- Auth middleware per app: `src/middlewares/require*Auth.js`; role checks via
  `requireDashboardRole(["admin"])` (role is read from the signed JWT).
- Central error handling in `src/middlewares/errorHandler.js` â€” clients never
  receive stack traces or raw Sequelize errors.
- Strict rate limiting on auth-sensitive routes (`authRateLimiter`), a global
  limiter in `src/app.js`.
- Schema changes: in development `DB_SYNC_ALTER=true` may sync models; for
  production use migrations (the `alter` flag is ignored in production).
- Uploaded media (ID documents, avatars) are stored as URLs supplied by the
  dashboard; validate them at the upload source before storing.

## Security notes for deployment

- Set `CORS_ORIGINS` to the exact dashboard/app origins.
- Set `TRUST_PROXY=true` behind a reverse proxy.
- Use short `JWT_EXPIRES_IN` for the dashboard and rotate secrets if leaked.
- Only `JWT_SECRET_DASHBOARD` is required; it must be at least 24 chars in
  production (boot fails otherwise).
