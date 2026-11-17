# KhedmaHub — Production Smoke Tests

**Runbook for the production release. Items marked ⛔ require real production infrastructure (domain/HTTPS/prod DB) and CANNOT be executed in the dev environment. Dev-verified items reference existing evidence.**

Execute in order after deployment-day steps 1–5 in [`DEPLOYMENT-PLAN.md`](../deployment/DEPLOYMENT-PLAN.md). Record pass/fail with timestamps; any Critical failure = stop go-live.

## 1. Infrastructure

| # | Test | How | Status gate |
|---|---|---|---|
| 1.1 | HTTPS certificate valid | browser padlock / `openssl s_client` | ⛔ Critical |
| 1.2 | HTTP → HTTPS redirect | `curl -I http://<domain>` → 301 | ⛔ Critical |
| 1.3 | Health endpoint | `curl https://<domain>/health` → `{"ok":true,"db":"up"}` | ⛔ Critical |
| 1.4 | CORS enforcement | preflight/POST from a foreign origin → blocked; from dashboard origin → allowed | ⛔ Critical |
| 1.5 | Security headers | response has `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` | ⛔ |
| 1.6 | Rate limiting live | 31 rapid `/auth/login` attempts → 429 on the auth limiter (do not exceed ~30 in test — stop once 429 observed) | ⛔ |
| 1.7 | SPA fallback | direct open of `https://<domain>/users` (as admin) serves app and shows Users page | ⛔ |
| 1.8 | Asset caching | hashed `*.js`/`*.css` served with long cache; `index.html` not cached | ⛔ |
| 1.9 | Logs flowing | no CORS warning in boot log; errors land in journald/log destination | ⛔ |
| 1.10 | Backup exists + is fresh | latest dump < 24 h old, stored off-server | ⛔ Critical |

## 2. Authentication

| # | Test | Expected |
|---|---|---|
| 2.1 | Admin login (real production credentials) | 200 + token; dashboard loads |
| 2.2 | User-role login | 200 + token; dashboard loads |
| 2.3 | Invalid credentials | 401, localized message, no stack traces |
| 2.4 | Logout | token cleared; protected routes → `/login` |
| 2.5 | Expired session (old token) | 401 → interceptor redirects to `/login` |
| 2.6 | Forgot password — full flow ⛔ | OTP email received (real delivery); verify + reset works; generic response for unknown email (no enumeration) |
| 2.7 | Resend cooldown | second OTP request within 60 s → 429 with `retryAfter` |
| 2.8 | OTP limits | 5 wrong codes invalidate; expired code rejected |
| 2.9 | Session revocation ⛔ (needs tokenVersion migration) | password change → old token 401 |

## 3. Authorization (final model: only Users Management is Admin-only)

| # | Test | Expected |
|---|---|---|
| 3.1 | Admin sees Users nav + page | ✅ |
| 3.2 | User: Users nav hidden | ✅ |
| 3.3 | User: direct `/users` URL | redirected to `/dashboard` |
| 3.4 | User: `GET/POST/PUT/DELETE /api/dashboard/auth/users` via API | 403 for all four verbs (independent of UI) |
| 3.5 | User: self-role-elevation attempt (`PUT /users/:id role=admin`) | 403 |
| 3.6 | User: create/delete client, provider; block/unblock; view document | 200/201 |
| 3.7 | User: create request, change status, stats | 200/201 |
| 3.8 | User: catalog create/delete craft category | 200/201 |
| 3.9 | Admin: everything above | allowed |

## 4. Business operations (both roles)

- Clients: list, create, update, delete (no-dependents) = 200/201; delete with live requests = 409.
- Providers: list, detail, create, approve/reject, block/unblock, delete (no-dependents), **identity document view**.
- Catalog: craft/service categories + public services read; craft create/update/delete.
- Requests: list, detail, create, status transitions (pending→accepted 200; accepted→pending 409; invalid 400), delete, stats, client/provider history.
- Pagination: `?limit/offset` respected; totals correct.
- Dashboard overview renders real stats.

## 5. Error handling & hygiene

- Unknown API route → structured 404 JSON (no stack).
- Invalid request body → 400 with safe message (no SQL/schema leakage).
- 5xx → generic `"Server error."` message in production.
- Browser console: zero errors on main pages (EN + AR).
- i18n: switch EN ⇄ AR, RTL/LTR layout intact on dashboard + login.
- Mobile viewport (390×844): no horizontal scroll on main pages.
- `ses_*.json`-style tooling artifacts: absent from deployment package.

## 6. Dev-verified (evidence exists, no production rerun needed for these internals)

- Full authorization matrix, 409 delete guards, OTP expiry/lockout/single-use reset, password policy, path-param validation: **backend suite 51/51** (2026-11-13, real server + DB, dev).
- Browser E2E matrix (nav hiding, direct-URL guard, logout redirect): **all green** (2026-11-13, dev).
- Test-data hygiene: zero `e2e-` residue; real business data untouched.

## 7. Post-release observation (first 24 h)

- Log watch: 5xx rate, 401 spikes (revocation), 409 spikes (new FK guards).
- `/health` polled every minute (platform monitor or simple cron+alert).
- DB: `Max_used_connections`, disk usage, slow-query log off by default is fine at this scale.
