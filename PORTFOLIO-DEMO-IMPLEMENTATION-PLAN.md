# KhedmaHub — Portfolio Demo Implementation Plan

Status: **PLAN ONLY — nothing in this document is implemented.** No source code, database records, credentials, or deployment state were modified while preparing it. Credential values referenced below are env-var *names*; actual secrets stay in `.env` and are never exposed here or in the UI.

---

## 1. Current architecture findings (existing, verified in code)

| Area | Finding |
|---|---|
| Stack | Angular 20 dashboard (`khedmahub-dashboard`) + Node/Express API (`khedmahub-backend`) + MySQL via Sequelize (`src/config/db.js`, pool max 10). Single database. |
| Auth flow | `POST /api/.../login` → `auth.controller.js` compares bcrypt hash, signs JWT (HS256, pinned in `src/utils/jwt.js`) with payload `{ sub, app: "dashboard", role, tv }`. Secret: `JWT_SECRET_DASHBOARD`. |
| Token TTL | `process.env.JWT_EXPIRES_IN \|\| "30d"` — one global TTL for all dashboard tokens. No refresh tokens. |
| Token storage | Frontend `auth.ts` stores token + role in `localStorage` (`dashboard_token`, `dashboard_role`). |
| Session validation | `requireDashboardAuth.js` verifies signature, scope, admin existence, and token-version (`tv`) match — role/password changes invalidate outstanding tokens. **Stateless: no server-side session table.** |
| Logout | **No logout endpoint exists.** Frontend `signOut()` only clears localStorage. There is no server-side session to terminate. |
| Roles | `admin` / `user` (`ROLES` set in auth controller; `requireDashboardRole(["admin"])` gates only `/users` endpoints; frontend `adminOnlyGuard` gates the Users route). All business CRUD (clients, requests, providers, catalog) is available to both roles. |
| Password reset | OTP flow (`/forgot`, `/verify-reset`, `/reset`) with hashed OTP store, resend cooldown, account-bound reset token. |
| Seeding | `src/seed/index.js`: idempotent, env-driven (`SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`), creates the admin account + `CraftCategory` + `ServiceCategory` basics only. Auto-seed is dev-only (`AUTO_SEED` ignored in production by `server.js`). **No seed script exists for clients / orders / providers / notifications.** |
| Demo data | Existing records were entered manually into the DB and are dummy/demo data. There is **no baseline snapshot artifact** of them anywhere in the repo. |
| Tests | `npm test` = startup-config + auth-recovery + search suites (Node, no DB container requirement). |

## 2. Existing demo account findings

- There is **no dedicated demo account** today. The only admin record is the env-seeded owner account — its credentials must never be displayed publicly.
- Nothing in the login UI hints at any credentials (verified: no demo/prefill logic in `login-page.component.*`).
- A public demo therefore needs: (a) a **new, dedicated demo account**, and (b) a way to surface its credentials safely.

## 3. Recommended demo login approach (new work, minimal)

- Add a **dedicated demo admin record** created by the existing idempotent seed, driven by new env vars `DEMO_ADMIN_EMAIL` / `DEMO_ADMIN_PASSWORD` (must satisfy the existing password policy). The owner admin's credentials are untouched and never rendered.
- Recommended role: **`user`** for phase 1 — zero new authorization code, existing `requireDashboardRole` / `adminOnlyGuard` behavior preserved, and the Users management page (admin-only) is simply not part of the demo. If recruiters later need the Users page, a phase-2 option is a `demo` role + targeted deny rules (block modifying other admins, block changing the demo account's own password/role via OTP reset).
- **Guardrail (new):** reject `/forgot` and `/reset` for the demo account (its email is not deliverable and its password must not be rotated by visitors).

## 4. Recommended data restoration strategy (the critical piece)

### Why the naive options are rejected
- **Global DB reset on every logout** — destroys concurrent visitors' sessions and the dataset between them. Rejected per requirements.
- **Relying on JWT expiry to restore data** — JWT expiry changes *nothing* in MySQL. Rejected.
- **Per-session isolated data** — would require tenant/session columns on every table. Too invasive for the existing schema. Rejected.

### Recommended: single-active-demo-session + static baseline restore
1. **Baseline artifact (new, one-time capture):** a curated `seed/demo-baseline.json` (or `.sql`) containing the demo-relevant tables — all models **except `Admin`**: Client, ClientAddress, ClientFavorite, ClientReview, Provider, ProviderDocument, ProviderReview, CraftCategory, ServiceCategory, PublicService, ServiceRequest, Notification. Excluding `admins` is deliberate: restoring the baseline must never revert the owner admin's password or role.
2. **Session registry (new):** small `demo_sessions` table (`id`, `started_at`, `last_seen_at`, `expires_at`, `status`). A unique "active" flag enforces **one active demo session at a time**; a second demo login while one is active receives a friendly "demo in use, try again in ~X minutes" response instead of silently racing another visitor's reset.
3. **Restore routine (new):** a server-side routine (Node/Sequelize, single connection, explicit transaction, FK-aware delete/insert order mirroring `models/index.js` associations) that re-imports the baseline. Protected by an in-process promise mutex so two restores can never overlap.
4. **When restore runs:** on explicit demo logout, and by a sweeper when the registry session expires. Never on ordinary admin logouts.
5. **Concurrency honesty:** this model trades availability for safety — at most one visitor gets a mutable demo at a time. If parallel demos are wanted later, the alternative is per-session sandbox schemas (schema clones per session) — significantly more infrastructure; out of scope for phase 1.

## 5. Session lifecycle design (new work)

- **Inactivity (30 min):** reuse the existing `GET /me` call the frontend already makes as a *heartbeat* — the demo controller updates `last_seen_at`. No new polling endpoint needed.
- **Max duration (2 h):** demo logins sign the JWT with a **per-login `expiresIn` override** (small change in `auth.controller.js`); the registry enforces the same cap.
- **Logout:** new `POST /demo/logout` (dashboard-auth) marks the session ended → triggers restore → frontend `signOut()` calls it first, then clears localStorage as today.
- **Expired sessions:** a sweeper (`setInterval` in `server.js`, dev-safe interval; production via the same loop or an external cron) ends sessions where `now > expires_at` or `now - last_seen_at > 30 min`, then restores the baseline **only if that session is the sole active session** (mutex + registry check).
- **Browser closure / disconnect:** cannot be detected reliably server-side with a stateless JWT — no beforeunload event is guaranteed to reach the server, and tabs can be killed abruptly. Accepted behavior: the abandoned session stays "active" until the 30-min inactivity window lapses, then the sweeper restores the baseline. This is the standard trade-off for stateless-token architectures and is documented in the UI notice ("session ends automatically").

## 6. Concurrency & security considerations

- **Demo credentials** are the only values shown in the UI; they authenticate only the demo record. Real secrets never leave `.env`.
- **No unauthenticated reset path:** the restore routine is internal to the backend (controller + sweeper). No public endpoint triggers it; `POST /demo/logout` requires a valid dashboard JWT, and restore is additionally guarded by session-registry ownership (you can only end *your own* demo session).
- **Abuse protection:** demo login goes through the existing `authLimiter`; the registry's single-active-session rule inherently rate-limits resets (≥30 min apart per visitor).
- **Existing authorization untouched:** `requireDashboardAuth`, `requireDashboardRole`, `adminOnlyGuard`, and the token-version invalidation all behave exactly as today for normal accounts.
- **Baseline restore never touches `admins`** — the owner account's password/role and the demo account itself survive restoration.

## 7. Exact files/modules needing changes (when implementation is approved)

| File | Change | New/Existing |
|---|---|---|
| `khedmahub-backend/src/seed/index.js` | seed demo admin from `DEMO_ADMIN_*` env vars; generate/copy baseline | existing |
| `khedmahub-backend/seed/demo-baseline.json` | curated dataset snapshot | new |
| `khedmahub-backend/src/apps/dashboard/controllers/demo.controller.js` | demo login/session start, heartbeat hook, logout→restore | new |
| `khedmahub-backend/src/services/demoSession.js` | registry model access + mutex + sweeper logic | new |
| `khedmahub-backend/src/utils/demoRestore.js` | transactional baseline re-import | new |
| `khedmahub-backend/src/apps/dashboard/controllers/auth.controller.js` | per-login TTL override for demo; deny forgot/reset for demo account | existing (small edits) |
| `khedmahub-backend/src/apps/dashboard/routes/auth.routes.js` (+`routes/index.js`) | `/demo/*` routes | existing (small edits) |
| `khedmahub-backend/migrations/<date>-demo-sessions.sql` | `demo_sessions` table | new (NOT executed during planning) |
| `khedmahub-backend/src/server.js` | start sweeper interval | existing (small edit) |
| `khedmahub-dashboard/src/app/features/login/login-page.component.html/.ts` | demo-credentials box: email + password + copy buttons + optional "public demo" notice; i18n'd | existing (small edits) |
| `khedmahub-dashboard/src/app/core/i18n/en.json`, `ar.json` | demo strings (both languages) | existing (small edits) |
| `khedmahub-dashboard/src/app/core/auth/auth.ts` + header signOut wiring | call demo logout before local sign-out when demo session | existing (small edits) |
| `khedmahub-backend/tests/demo-session.test.cjs` | restore/lock/expiry tests | new |

## 8. Implementation phases & tests

- **Phase 1 — Demo session foundation (backend):** migration + registry + baseline artifact + restore routine + single-active-session lock + sweeper. Testable headlessly (restore round-trip test, concurrent-lock test, expiry-sweep test) without any UI change.
- **Phase 2 — Demo account & login UI:** seed demo admin, credentials box on login page (EN/AR), demo login branch with 2 h TTL, deny forgot/reset for demo.
- **Phase 3 — Session wiring:** heartbeat via `/me`, `POST /demo/logout` + frontend sign-out hook, sweeper interval, "demo in use" UX.
- **Phase 4 (optional):** `demo` role with Users-page access + targeted deny rules; per-session sandbox schemas if concurrent demos are demanded.

## 9. Infrastructure / database requirements

- One new table (`demo_sessions`) — migration file prepared **and executed only during implementation**, per the existing migration runbook.
- Baseline capture: a one-time, developer-run export of the current demo dataset (script or manual `mysqldump` of business tables) committed as `seed/demo-baseline.json`. Must be re-captured whenever demo content is intentionally refreshed.
- No new dependencies required (mutex + intervals are plain Node; Sequelize handles the restore transaction). Hosting needs nothing beyond current Node + MySQL access.

---

## Recommended first phase

**Phase 1 — Demo session foundation (backend only).** It is the smallest phase that de-risks the critical requirement: baseline artifact + transactional restore + single-active-session lock + sweeper, all verifiable by automated tests before any public exposure. The login UI (phase 2) should go live only after phase 1's restore behavior passes its tests, so visitors never mutate an unprotected dataset.
