# KhedmaHub â€” Production Readiness Report (Dashboard-Only Edition)

**Date:** 2026-11-12, updated 2026-11-13 (Phase 1 hardening â€" Â§17) Â· **Branch:** `chore/khedmahub-dashboard-review` Â· **Scope:** final architecture change (Client/Provider app removal), auth fixes (Forgot Password, password policy), re-audit of every previous finding, real QA against the real backend/database.

> **Documentation note (2026-11-14, Phase 5+):** this report is preserved as a **historical engineering log** (Phases 1–3). Some findings have since evolved and are annotated inline rather than rewritten: §19.2's dependency-audit numbers were superseded by Phase 5 remediation (backend 10 → 2 accepted moderate, dashboard 9 high → 0 in production scope); §19.1's repository-integrity finding was resolved by the `d0767fb` commit + push; §19.6's "CI not committed" note is outdated (the workflow is now committed and active). Current numbers live in [`../security/PHASE-5-SECURITY-AND-DEMO-ARCHITECTURE-REPORT.md`](../security/PHASE-5-SECURITY-AND-DEMO-ARCHITECTURE-REPORT.md).

**Product definition (final, owner-decided):** KhedmaHub = **Admin Dashboard (Angular) + Backend API (Node/Express) + MySQL**. The Client App and Provider App are removed from the product and the repository.

---

## 1. Final product scope and architecture

| Layer | Technology | Status |
|---|---|---|
| Admin Dashboard | Angular 21 (standalone components, `kh-*` design system, EN/AR + RTL/LTR) | âœ… Retained, all features preserved |
| Backend API | Express 5 + Sequelize 6, single process, `/api/dashboard/*` | âœ… Retained, cleaned |
| Database | MySQL `dakrory_backend` (real business data, untouched) | âœ… Retained, tables preserved |
| Client App | Backend sub-app `src/apps/client/` (`/api/client/*`) | âŒ Removed |
| Provider App | Backend sub-app `src/apps/provider/` (`/api/provider/*`) | âŒ Removed |

No new architecture was introduced. The Dashboard's routes, components, design tokens, modals, translations, and responsive layouts are unchanged except for the fixes listed below.

## 2. Client App removal details

**Dependency audit result (before deletion):** every Dashboard service call targets `/api/dashboard/*` (`clients-service.ts`, `orders.service.ts`, `providers-service.ts`, `users-service.ts`, `auth`). Zero references to `/api/client/*` from the Dashboard. All 19 files under `khedmahub-backend/src/apps/client/` served the removed app exclusively.

Removed (untracked files were backed up first to a local temp backup folder outside the repository — path redacted for publication; not tracked in Git):

- `src/apps/client/` â€” 19 files: controllers (`auth`, `crafts`, `services`, `requests`, `profile`, `addresses`, `favorites`, `providers`, `notifications`), routes (9 + `index.js`)
- `src/middlewares/requireClientAuth.js`
- `JWT_SECRET_CLIENT` from `server.js` required-env list and secret-strength check

## 3. Provider App removal details

Same audit result: no Dashboard reference to `/api/provider/*`.

Removed (backup at `...removed-apps-backup\provider\`):

- `src/apps/provider/` â€” 13 files: controllers (`auth`, `requests`, `profile`, `notifications`, `reviews`, `clients`), routes (5 + `index.js`)
- `src/middlewares/requireProviderAuth.js`
- `JWT_SECRET_PROVIDER` from `server.js` required-env list and secret-strength check

## 4. Backend cleanup details

- `src/routes/index.js` rewritten: mounts only `/api/dashboard` (was client/provider/dashboard).
- `server.js`: required env now `[DB_NAME, DB_USER, JWT_SECRET_DASHBOARD]`; production secret-length check covers only `JWT_SECRET_DASHBOARD`.
- Removed-app route verification (live): `POST /api/client/auth/login` â†’ **404**, `GET /api/provider/requests` â†’ **404**, dashboard endpoints â†’ **200**. Backend boots clean; `GET /health` â†’ `{ok:true,db:"up"}`.
- Documentation cleaned: `README.md` (single-app description, scope-change note), `.env.example` (only `JWT_SECRET_DASHBOARD` required; removed secrets documented).
- Repo-wide sweep: **no leftover references** to `apps/client`, `apps/provider`, `requireClientAuth`, `requireProviderAuth`, `JWT_SECRET_CLIENT`, `JWT_SECRET_PROVIDER` in `src/`.
- No unused npm dependencies found (backend `package.json` has no client/provider-specific packages).

## 5. Retained Dashboard backend dependencies

**All models kept** â€” including `ClientAddress`, `ClientFavorite`, `ClientReview`, `ProviderReview`, `Notification` â€” because they describe existing MySQL tables holding real business data. Only the removed apps' **HTTP surfaces** died; the Dashboard still manages the same records through `/api/dashboard/*`.

Retained endpoints (all verified working after removal):

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/login`, `GET /auth/me`, `POST /auth/forgot`, `POST /auth/reset` |
| Users | CRUD `/auth/users` (admin-only) |
| Clients | `GET /clients`, `POST /clients`, `DELETE /clients/:id` |
| Providers | list/get/create/approve/reject/block/unblock, `GET /:id/document` (admin-only), **`DELETE /:id` (new, admin-only)** |
| Catalog | craft-categories CRUD, service-categories CRUD, public-services CRUD (admin for mutations) |
| Requests | list/get/create/setStatus/delete/stats/clientHistory/providerHistory |

Shared middleware kept: `requireDashboardAuth`, `requireDashboardRole`, `authRateLimiter`, `errorHandler`, `notFound`; utils: `password.js`, `passwordPolicy.js` (new), `otp_store.js` (reused for recovery), `jwt.js`, `slugify.js`, `asyncHandler.js`.

## 6. Database dependency and deletion-policy audit

Live inspection of `information_schema` (13 FKs, **all were `ON DELETE CASCADE`**):

| FK | Table.Column | Old rule | Recommended rule |
|---|---|---|---|
| `service_requests_ibfk_37` | service_requests.clientId | CASCADE | **RESTRICT** (prepared) |
| `service_requests_ibfk_38` | service_requests.providerId | CASCADE | **RESTRICT** (prepared) |
| `provider_reviews_ibfk_22/23` | provider_reviews.providerId/clientId | CASCADE | **RESTRICT** (prepared) |
| `client_reviews_ibfk_22/23` | client_reviews.providerId/clientId | CASCADE | **RESTRICT** (prepared) |
| `providers_ibfk_1` | providers.craftCategoryId | CASCADE | **RESTRICT** (defense-in-depth; app already refuses) |
| `client_addresses_ibfk_1` | client_addresses.clientId | CASCADE | keep CASCADE (personal data, no business history) |
| `client_favorites_ibfk_1` | client_favorites.clientId | CASCADE | keep CASCADE (transient) |
| `provider_documents_ibfk_1` | provider_documents.providerId | CASCADE | keep CASCADE (no orphan PII) |
| `*_reviews_ibfk_24` | reviews.requestId | CASCADE | keep CASCADE (review attached to request) |
| `public_services_ibfk_1` | public_services.categoryId | CASCADE | keep CASCADE (guarded in app) |

**âš ï¸ Awaiting owner approval â€” nothing was executed:**
`khedmahub-backend/migrations/2026-11-11-fk-delete-policy.sql` converts the 7 history-critical FKs to `ON DELETE RESTRICT`. Impact: no data changes, no drops; running it changes delete behavior so that a client/provider with request history cannot be deleted at the DB level. Stop-point honored per instructions.

**Application-level guards (implemented and verified live, effective even before the migration):**

- `DELETE /clients/:id` â†’ **409** `{message, requestCount}` if the client has service requests (verified: 409 with history â†’ 200 after test request removed).
- `DELETE /providers/:id` (new, admin-only) â†’ **409** `{message, requestCount}` if the provider has service requests (verified: 409 â†’ 200 after cleanup); **403** for `role:"user"` (verified); 404 for missing id (verified).

No records were deleted; all QA used isolated `e2e-` rows with cleanup (residual check: **0**).

## 7. Service Hub root cause and verified fix

**What "Service Hub" actually is:** no such string exists in the codebase. The service-facing Dashboard area is **Services â†’ Catalog** (`/services/catalog`, `services-catalog.component`) and **Services â†’ Service List** (`/services/service-list`, `service-list.component`), both calling `ServicesService` â†’ `/api/dashboard/catalog/*`.

**Full lifecycle traced:** component â†’ `services.service.ts` â†’ `environment.apiUrl` (`/api`, same-origin via `proxy.conf.json`) â†’ `GET /api/dashboard/catalog/service-categories` + `/catalog/public-services` â†’ `requireDashboardAuth` â†’ `catalog.controller` â†’ Sequelize â†’ MySQL â†’ UI.

**Verified live against the real database (no mocks):**

- Catalog page renders 3 real categories (Ù…Ø·Ø§Ø¹Ù…/restaurants, ØµÙŠØ¯Ù„ÙŠØ§Øª/pharmacies, Ø³ÙˆØ¨Ø± Ù…Ø§Ø±ÙƒØª/supermarkets) with live service counts merged from `/public-services`.
- Service List renders real services (Abo Yousef Elsory, Mac) for `?categoryId=1&catalog=restaurants`; debounced search filters 2 â†’ 1 ("Mac"); sort and filters render; EN + LTR confirmed; backend endpoints return 200.
- `?action=add` handoff opens the create modal (verified in E2E part 1).

**Root cause of the reported "integration problem": none found.** The pages call the correct endpoints and the backend returns real data. A blank panel can appear transiently while the SPA boots (first paint before the router resolves) â€” full renders were confirmed in repeated checks. One i18n suspicion (`servicesPages.searchPlaceholder`) was investigated and disproven: the templates use the nested `servicesPages.catalog.searchPlaceholder` / `servicesPages.serviceList.searchPlaceholder`, which exist in **both** en.json and ar.json. A legacy, unused top-level `servicesPages.searchPlaceholder` key exists only in ar.json (harmless).

## 8. Forgot Password implementation and test results

**Root cause (original defect):** the login-page button was a dead `<button type="button">` â€” no route, no component, no backend endpoints.

**Second defect found and fixed this pass (critical OTP-verification bypass):** the old frontend advanced to the New-Password step purely on frontend state â€” `submitOtp()` moved the stepper forward without any server call, and the old `POST /auth/reset` accepted `{email, code, password}`, validating the typed code only at the final step. Result: entering an arbitrary code like `1456` "worked" until the last step, and the New-Password screen was reachable without server verification. **Fix (server-authoritative flow):**

- **New endpoint `POST /auth/verify-reset {email, code}`** â€” validates the actual OTP server-side and on success issues a **reset authorization token**: 256-bit `crypto.randomBytes`, bound to the account's email, 10-minute TTL, single-use, timing-safe compared, stored server-side (`otp_store.js` `resetTokens` Map). The New-Password step is reachable **only** with this token.
- **`POST /auth/reset` now requires `{email, resetToken, password}`** â€” a typed code alone (or a direct call without a token) can never change a password. Password policy is validated **before** consuming the token, so a weak password does not burn the authorization.
- Frontend holds `resetToken` in memory only; a page refresh at step 3 safely returns to the code step.
- OTP expiry (10 min), single-use, 5-wrong-attempts lockout, and a new **60s resend cooldown** (HTTP 429 + `retryAfter`, driving the UI countdown via `resendAfter`) are all enforced server-side. `devOtp` remains **dev-only** (`NODE_ENV !== 'production'`).

**Standalone layout fix:** `app.component.ts` `showShell` excluded only `/login`, `/register`, `/auth*` â€” `/forgot-password` rendered inside the Dashboard shell (header + sidebar + nav). Added `/forgot-password` to the exclusion list: recovery now renders as a full-screen standalone auth page via correct routing (no CSS hacks); refresh/deep-link and "Back to sign in" verified live, EN/LTR and AR/RTL both correct, responsive down to 390px mobile.

**OTP UI rebuilt:** six separate digit inputs (`inputmode=numeric`, `autocomplete=one-time-code`), auto-advance, Backspace-to-previous, Arrow-key navigation, full-code paste distribution, select-on-focus, red invalid state with cleared inputs, verifying/loading state, double-submit prevention, resend countdown from the backend's real policy, aria-labels per digit, `role="alert"`/`aria-live` feedback. A real-keystroke defect was found and fixed during testing: `*ngFor` over a primitive string array without index-based `trackBy` made Angular recreate input nodes on each keystroke (values duplicated/corrupted); fixed with `trackBy: otpTrack` and verified with real typing (`123456` typed â†’ `123456` stored; Backspace â†’ `12345`).

**Visible password checklist now shows only 6 practical rules** (min 8 chars, upper, lower, digit, special, no whitespace) â€” the internal bcrypt 72-character cap is enforced silently by the backend (Â§9) and no longer appears as a user-facing "requirement".

**Automated backend suite (`khedmahub-backend/tests/auth-recovery.test.cjs`, `npm test`, runs against the real server + DB, no mocks): 21/21 PASS**

| # | Case | Result |
|---|---|---|
| 1 | Admin login (setup) | âœ… |
| 2 | Isolated `e2e-` user created | âœ… |
| 3 | `/forgot` returns dev OTP in dev | âœ… |
| 4 | `/forgot` exposes resend policy | âœ… |
| 5 | Resend within cooldown â†’ 429 + retryAfter | âœ… |
| 6 | Incorrect OTP rejected (400) | âœ… |
| 7 | Correct OTP â†’ resetToken issued | âœ… |
| 8 | OTP reuse after verification rejected | âœ… |
| 9 | `/reset` without resetToken rejected | âœ… |
| 10 | `/reset` with garbage token rejected | âœ… |
| 11 | Token of another account rejected (cross-account) | âœ… |
| 12 | Real admin password untouched by cross-account attempt | âœ… |
| 13 | Weak password â†’ 400, token preserved (not burned) | âœ… |
| 14 | Valid authorization â†’ reset succeeds | âœ… |
| 15 | Authorization reuse after success rejected | âœ… |
| 16 | Login with new password â†’ 200 | âœ… |
| 17 | Old password â†’ 401 | âœ… |
| 18 | Expired OTP rejected (real TTL expiry) | âœ… |
| 19 | 5 wrong attempts all rejected | âœ… |
| 20 | Lockout: correct code rejected after 5 strikes | âœ… |
| 21 | Expired reset authorization rejected | âœ… |

**Browser E2E (real flow, `e2e-ui2@x.com`, screenshots captured):** wrong code `145678` â†’ "Invalid or expired verification code", red inputs, **stayed on step 2** (New Password NOT reachable); correct code â†’ step 3; strong password + confirm â†’ done screen; login with new password 200, old 401. Second EN/LTR flow (`e2e-ui3@x.com`): full-code paste â†’ verify â†’ step 3; refresh/deep-link on `/forgot-password` renders a fresh standalone page. Mobile 390Ã—844 AR/RTL capture: 6 digit boxes, no overlap, no horizontal scroll, countdown visible (screenshots captured to a local temp directory - path redacted for publication).

**Delivery channel: EMAIL.** Dashboard accounts authenticate by `admins.email` and have **no phone column** â€” recovery is email-based end to end (frontend label, backend lookup, OTP key). Provider status: **BLOCKED for production** â€” see Â§14 for the prepared provider options (no account created, nothing purchased).

## 9. Password policy and enforcement coverage

**Backend is the source of truth** (`src/utils/passwordPolicy.js`): 8â€“72 characters (72 = bcrypt's input limit; longer rejected instead of silently truncated â€” this cap is **internal only and no longer displayed** as a user-facing rule), â‰¥1 uppercase, â‰¥1 lowercase, â‰¥1 digit, â‰¥1 special char, no whitespace, common-password blocklist (maintainable set incl. `Admin12345`, `Password1`, `Qwerty123!`, leet variants).

**Visible frontend checklist (Forgot Password): exactly 6 rules** â€” min 8 chars, uppercase, lowercase, digit, special char, no whitespace â€” updated live while typing. The 72-char cap stays enforced server-side on every password-setting endpoint; nothing is silently truncated.

Applied everywhere a Dashboard password is set: `createUser`, `updateUser`, `createClient`, `createProvider`, `resetPassword` (Forgot Password). No trimming of stored passwords.

**Backend test table (POST /auth/users â€” all live):**

| Password | Expected | Result |
|---|---|---|
| `abc123` | 400 | âœ… 400 |
| `Abc12345` | 400 (no special) | âœ… 400 |
| `Abc!2345` | 201 | âœ… 201 |
| `abcdefgh!` | 400 (no upper/number) | âœ… 400 |
| `ABCDEFGH!1` | 400 (no lower) | âœ… 400 |
| `Abcdefg!` | 400 (no number) | âœ… 400 |
| `Abcdef g1!` (space) | 400 | âœ… 400 |
| `Admin12345` (common) | 400 | âœ… 400 |
| `E2e-Str0ng!pass` | 201 | âœ… 201 |

Client/provider creation endpoints verified rejecting `abc123` (400). Frontend checklist behavior verified in the browser (see Â§8). All test accounts (`e2e-%@x.com`) were deleted after testing.

## 10. Authentication and security findings (current state)

- **Login/JWT:** HS256-pinned verification, `role` read from the signed token, login rate-limited (`authLimiter`), invalid-credential message localized (EN/AR verified in browser).
- **Role enforcement (final, owner-approved 2026-11 â€” see Â§18):** the ONLY permission difference between `role:"admin"` and `role:"user"` is **Users Management**: every `/auth/users` verb returns 403 for `role:"user"` (verified live: GET / create / self-update / self-delete / self-role-elevation all 403). Everything else (clients, providers incl. documents + approve/reject/block/unblock, catalog mutations, requests incl. status changes, stats) is available to both roles â€” verified live.
- **401 handling:** expired token â†’ global interceptor logs out â†’ `/login?returnUrl=` (verified in browser E2E).
- **OTP:** expiry, attempt limit, single-use verified; production OTP exposure eliminated (verified with a real production-mode boot).
- **Session after password change/reset: âœ… implemented this pass.** Design: integer `admins.tokenVersion` embedded in every dashboard JWT (`tv` claim at login); every password change/reset bumps the version (`src/utils/tokenVersion.js`), and `requireDashboardAuth` (now async) rejects tokens whose `tv` no longer matches â€” immediate revocation of all existing sessions. **Graceful compatibility:** the column does not exist yet (migration `migrations/2026-11-12-add-token-version.sql` **prepared, not executed**); until it is applied the check behaves as version 0 â€” no breakage, revocation activates automatically the moment the migration runs. Legacy tokens without `tv` remain valid (documented transition).
- **Secrets/env:** production refuses to boot without required vars and with a secret <24 chars; verified production boot with explicit env works (`/health` 200, db up). `.env` remains uncommitted; secrets are dev-local.
- **PII for `role:"user"`:** resolved as an explicit business decision (owner, 2026-11): the Dashboard is an internal staff tool; non-admin users intentionally have the same business-data access as admins (clients, providers incl. identity documents, requests). The only restricted surface is Users Management. Controls kept: all data requires a valid Dashboard JWT; no passwords/JWTs/OTPs/tokens are logged; no data is exposed outside the Dashboard APIs.
- No sensitive values (tokens, OTPs, hashes) appear in logs or error responses in tested flows.

## 11. Previous report findings â€” current statuses

| # | Finding | Status |
|---|---|---|
| 1 | Hardcoded localhost API URL in prod build | âœ… Fixed & verified (same-origin `/api`, prod build OK) |
| 2 | OTP disclosure via HTTP | âœ… Fixed & verified (dev-only `devOtp`; production probe shows none) |
| 3 | Missing rate limiting | âœ… Fixed & verified (per-route + global; login throttled) |
| 4 | Duplicate DB indexes | âœ… Fixed (56 dropped in prior pass) |
| 5 | Overly permissive CORS | âœ… Fixed (allow-list via `CORS_ORIGINS`; unset = dev only) |
| 6 | Missing security headers | âœ… Fixed (prior pass) |
| 7 | Missing production env validation | âœ… Fixed & verified (fail-fast boot probe) |
| 8 | Unsafe prod schema sync (`alter`) | âœ… Fixed (ignored in production) |
| 9 | Missing graceful shutdown | âœ… Fixed (prior pass) |
| 10 | Raw Sequelize error leakage | âœ… Fixed (central error mapping) |
| 11 | JWT algorithm validation | âœ… Fixed (HS256 pin) |
| 12 | Missing hot-query indexes | âœ… Fixed (prior pass) |
| 13 | Missing global 401 handling | âœ… Fixed & verified (browser E2E) |
| 14 | Weak deletion confirmation | âœ… Fixed & verified (typed-email delete; E2E part 1) |
| 15 | JWT payload logging | âœ… Fixed (prior pass) |
| 16 | Unsafe URL handling / XSS | âœ… Fixed (`safeHref` scheme guard) |
| 17 | Duplicate client+server filtering | âœ… Fixed (H10 removals) |
| 18 | Unpaginated dashboard requests | âœ… Fixed (pagination + NaN guards) |
| 19 | Dangerous cascading FK deletes | ðŸŸ¡ Partially fixed â€” app-level guards verified live; **DB migration prepared, awaiting owner approval** |
| 20 | Missing provider deletion endpoint | âœ… Fixed & verified (new admin-only `DELETE /providers/:id` with history guard) |
| 21 | Missing request status transition validation | âœ… Fixed & verified (`acceptedâ†’pending` now 409; invalid status 400; live probes) |
| 22 | Weak/inconsistent password requirements | âœ… Fixed & verified (Â§9, backend + frontend) |
| 23 | Duplicated error handling / i18n divergence | âœ… Fixed this pass â€” shared `serverErrorMessage()` util (`core/utils/server-error.ts`); 5 identical `TranslateService`-based `readErr()` copies replaced (service-list, services-catalog, craftsmen-categories, craftsmen-list, orders). The 2 `I18nService`-based variants (clients-page key-translation, admin-users fallback key) intentionally kept â€” different behavior by design |
| 24 | Modal a11y (role/aria) | âœ… Fixed this pass (`role="dialog"` + `aria-modal="true"` on all 4 catalog/craftsmen modals; delete modal already had them) |
| 25 | Excessive PII visibility for `role:"user"` | ðŸ”µ Requires business decision (unchanged intentionally) |
| 26 | Stray files / dead code | ðŸŸ¡ Partially open: `ses_*.json` artifact identified (OpenCode agent session metadata â€” token-usage counters only, **no credentials**); not Git-tracked and now covered by a root `.gitignore` rule; file deletion left to owner. craftsmen-list dead viewTab machinery documented |
| 27 | Client/Provider app code in backend | âœ… Fixed â€” fully removed (Â§2â€“4), verified no leftovers |
| 28 | Forgot Password broken | âœ… Fixed & verified (Â§8) |
| 29 | Service Hub integration problem | âœ… Investigated â€” no defect exists; integration verified against real backend (Â§7) |
| 30 | `completed`/`cancelled` request statuses unreachable | âœ… Not applicable after scope change (dashboard statuses are pending/accepted/rejected only; enforced server-side) |
| 31 | `bumpTokenVersion` called with a Model instance (revocation would silently fail post-migration) | âœ… **Fixed & unit-verified this phase** (Â§17.1) |
| 32 | Session revocation ran *before* a successful password update (failed update logged users out) | âœ… **Fixed this phase** (Â§17.1) |
| 33 | Craft-category create used `upsert` â€” array-shaped 201 response + silent update on race conflict | âœ… **Fixed & tested this phase** (Â§17.2) |
| 34 | `POST /auth/reset` 400 response leaked internal authorization state (`reason: used/expired/missing`) | âœ… **Fixed & tested this phase** (Â§17.3) |
| 35 | Delete guards ignored reviews (raw DB error post-FK-migration instead of clean 409) | âœ… **Fixed this phase** â€” review-count pre-checks added; FK-bound reality documented (Â§17.4) |
| 36 | Non-numeric `:id` path params in requests **and catalog** routes reached the DB (NaN â†’ raw error â†’ generic 400) | âœ… **Fixed & tested this phase** (Â§17.5) |
| 37 | Production boot accepted unset `CORS_ORIGINS` silently | âœ… **Fixed this phase** â€” loud boot warning (Â§17.6) |
| 38 | No lint/type-check config (`ng lint` absent) | ðŸ”µ Not a defect â€” recommended follow-up (add ESLint); type-checking is already enforced by the Angular build |

## 12. Tests executed and actual results

| Suite | Result |
|---|---|
| **Backend hardening + recovery suite (`npm test`, real server + DB, no mocks)** | ✅ **51/51** (21 recovery + 13 hardening at Phase 1; +17 authorization-matrix/validation cases in Phase 2 — §18) |
| Backend boot & health (dev + production-mode probes) | âœ… 200 `{ok:true,db:"up"}` |
| Removed-app routes â†’ 404; dashboard routes â†’ 200 | âœ… |
| Delete guards (client/provider/403/404/clean-delete) | âœ… 6/6 |
| Password policy table (backend) | âœ… 9/9 + client/provider create 2/2 |
| Status transitions (live): pendingâ†’accepted 200, acceptedâ†’pending 409, acceptedâ†’rejected 200, invalid 400 | âœ… |
| Production OTP probe (real prod-mode boot): no `devOtp`; generic message | âœ… |
| Angular unit tests (`npm test`) | âœ… 8/8 (4 files) |
| Angular production build (`npm run build`) | âœ… green after all changes (2 pre-existing SCSS budget warnings, non-blocking) |
| Browser E2E part 1 (login 401 EN/AR, expired-token redirect, `?action=add` Ã—3, typed-email delete) | âœ… re-run green after Phase-1 refactors |
| Browser E2E part 2 (auth, users CRUD, clients, providers CRUD + approve/block/unblock/document, requests + transitions, pagination, 409 delete-guard, cleanup) | âœ… re-run green (all 4xx are expected negative assertions) |
| Browser E2E part 2b (low-privilege enforcement Ã—4, user CRUD, search) | âœ… re-run green |
| **Recovery browser E2E:** wrong code `145678` rejected, stays on step 2; correct code â†’ step 3; full reset â†’ login 200 / old pw 401 | âœ… (screenshots captured) |
| **Recovery UX E2E:** paste full code, real-keystroke typing `123456` + Backspace, EN/LTR + AR/RTL, refresh/deep-link standalone, mobile 390Ã—844 no-h-scroll | âœ… |
| Service Hub live checks (Â§7) | âœ… |
| Test-data hygiene | âœ… all `e2e-` rows removed; residual = 0; real admin credential untouched |

Not tested (blocked/external): real email/SMS delivery (no provider â€” Â§8/Â§14); FK RESTRICT + tokenVersion behavior in the DB (both migrations prepared, awaiting approval; app-level equivalents tested instead).

## 13. Remaining blockers

1. **Email/SMS OTP delivery** â€” no provider configured; production password recovery is **BLOCKED**. Recovery identifier is **email** (accounts have no phone column). Required: a provider account + credentials (see Â§14 options), integration at the `issueOtp` call site, and one real successful delivery test. Nothing was purchased or activated.
2. **FK deletion-policy migration** — `migrations/2026-11-11-fk-delete-policy.sql` prepared; full review in **[`MIGRATION-REVIEW.md`](../database/MIGRATION-REVIEW.md)** (constraint names re-verified against the live DB on 2026-11-13); needs explicit owner approval to execute (app-level guards already active).
3. **tokenVersion migration** â€” `migrations/2026-11-12-add-token-version.sql` prepared (additive `INT NOT NULL DEFAULT 0` on `admins`); supporting code verified and a revocation-blocking bug fixed this phase (Â§17.1); needs owner approval to execute.
4. ~~`role:"user"` PII scope~~ **RESOLVED (Phase 2, owner-approved):** the Dashboard is an internal staff tool; non-admins intentionally have the same business-data access as admins; only Users Management is admin-only (§18). The previous recommendation to restrict/redact client PII was superseded by this decision.
5. **Stray root file** `ses_*.json` â€” identified (agent tooling artifact, no sensitive content), gitignored; owner may delete.

### Â§13a. FK migration review â€” impact of each of the 7 changes (review only; NOT executed)

Constraint names verified against the live DB on 2026-11-12 â€” all 7 match exactly.

| Constraint | Column â†’ Table | Today | After | Practical impact |
|---|---|---|---|---|
| `service_requests_ibfk_37` | `service_requests.clientId` â†’ `clients` | CASCADE | RESTRICT | Deleting a client can no longer silently destroy their service requests (order history). A delete attempt with existing requests is refused at DB level (409 via app guard already). |
| `service_requests_ibfk_38` | `service_requests.providerId` â†’ `providers` | CASCADE | RESTRICT | Same for providers: request history survives provider deletion. |
| `provider_reviews_ibfk_22` | `provider_reviews.providerId` â†’ `providers` | CASCADE | RESTRICT | Reviews are historical records; a provider can't be removed while reviews reference them. |
| `provider_reviews_ibfk_23` | `provider_reviews.clientId` â†’ `clients` | CASCADE | RESTRICT | Same for the reviewing client. |
| `client_reviews_ibfk_22` | `client_reviews.providerId` â†’ `providers` | CASCADE | RESTRICT | Same protection for client-written reviews. |
| `client_reviews_ibfk_23` | `client_reviews.clientId` â†’ `clients` | CASCADE | RESTRICT | Same protection for the reviewed client side. |
| `providers_ibfk_1` | `providers.craftCategoryId` â†’ `craft_categories` | CASCADE | RESTRICT | Defense-in-depth: deleting a craft category can't cascade-delete all its providers (app already refuses; DB now also refuses). |

Preserved as CASCADE (correct â€” no business history lost): `client_addresses.clientId`, `client_favorites.clientId`, `provider_documents.providerId`, `*_reviews.requestId` (reviews attach to a request), `public_services.categoryId` (admin-only intentional delete, app-guarded).

Operational note: `ON UPDATE CASCADE` kept; no data modified, nothing dropped. Effect on retained Dashboard flows: deletes of clients/providers/categories with dependents now fail at the DB level â€” the app already surfaces this as a 409 with a localized message, so UX is unchanged. Deletes of records without dependents still work. Historical data is preserved. Run in a maintenance window with the app stopped.

## 14. Required external configuration (including email/SMS)

- **Recovery delivery provider (BLOCKED until configured):** recovery identifier is **email** â€” recommended option is a transactional email API:
  - **Option A (recommended) â€” Resend** (matches the email identifier; free tier exists): `RESEND_API_KEY=re_...`, `MAIL_FROM="KhedmaHub <no-reply@yourdomain.com>"`.
  - **Option B â€” generic SMTP** (any provider): `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`.
  - **Option C â€” SMS** (only if phone-based recovery is ever added; accounts currently have **no phone column**, so SMS is not a match today): `SMS_PROVIDER_URL`, `SMS_API_KEY`, `SMS_SENDER_ID`.
  - All names documented in `khedmahub-backend/.env.example` with comments; **no credentials invented, nothing purchased or activated**. Integration point: the `issueOtp` call site in `auth.controller.js` `forgotPassword`.
- **Production env:** `DB_*`, `JWT_SECRET_DASHBOARD` (â‰¥24 chars; `.env` is auto-skipped in production by design), `CORS_ORIGINS` (exact dashboard origin), `TRUST_PROXY=true` behind nginx, `JWT_EXPIRES_IN` (consider shortening now that tokenVersion revocation exists).
- MySQL access + backups; run the two approved migrations in a maintenance window.

## 15. Deployment readiness

**Ready to deploy (verified):** backend boots in production mode with proper env, health check green, security posture (headers, CORS, rate limits, OTP gating, error mapping, env validation) verified; dashboard production build succeeds; removed apps fully gone.

**Not ready without:** an email/OTP delivery provider (recovery â€” Â§14), execution of the two prepared migrations (FK policy, tokenVersion â€” Â§13), production secrets management (no `.env` in prod), and the open decisions in Â§13.

## 16. Realistic readiness assessment (Dashboard-only product)

**Assessment: ~90% — production-ready core; one hard external blocker (delivery provider) and two pending migrations (updated after Phase 2 — §18).**

Basis (evidence-driven, not aspirational):

- All Dashboard management features work against the real backend/database (browser E2E + API probes, re-run green in Phase 2).
- The final Admin/User authorization model (owner-approved, §18) is implemented, automated (backend matrix cases), and browser-verified (nav hiding, direct-URL guard, logout redirect). The former §13.4 PII decision is resolved.
- Authentication is materially stronger: server-authoritative OTP verification with single-use reset authorization (bypass eliminated), immediate session revocation implemented (activates with its migration), rate limits and resend cooldown enforced server-side.
- Backend suite now **51/51**, Angular **8/8**, production build green, all browser E2E parts green, zero `e2e-` test residue, real business data untouched (4 clients / 8 providers / 9 requests / 4 admins).
- Remaining ~10%: Resend credentials + one real delivery test (hard blocker), execution of the two prepared migrations (reviewed, safe, awaiting owner approval — execution plan in [`MIGRATION-REVIEW.md`](../database/MIGRATION-REVIEW.md)), and CI wiring for the test suite.

Reaching ~95-97% requires: email provider configured + one successful real delivery, both migrations approved and executed, and the suite wired into CI.

---

## 17. Phase 1 â€” Final Technical & Security Hardening (2026-11-13)

A full re-audit of the backend (every route, controller, middleware, util, model), the Angular auth layer (guards, interceptor, routes), and both prepared migrations â€” verifying prior claims against actual code, not reports.

### 17.1 Session-revocation bugs fixed (latent, security-relevant)

- **Bug:** `resetPassword` called `bumpTokenVersion(admin)` with a Sequelize **Model instance** instead of `admin.id` â€” the SQL parameter would bind garbage and the version bump would silently fail once the tokenVersion migration runs (masked today because the column doesn't exist; the no-op path hid it). **Fixed:** `bumpTokenVersion(admin.id)`, called *after* the password change is persisted.
- **Bug:** `updateUser` bumped the token version *before* the update â€” a failed update (e.g. 409 email conflict) would still have revoked the target's sessions. **Fixed:** bump only after a successful `admin.update(patch)`.

### 17.2 Craft-category create: `upsert` regression fixed

`createCraftCategory` used `CraftCategory.upsert(...)`, returning an array-shaped 201 body (`[instance, created]`) and silently *updating* on a race conflict despite the pre-check 409. **Fixed:** plain `create(...)` with the documented object shape. Covered by an automated test ("craft create: 201 with object item (not array)").

### 17.3 Reset-authorization state leak removed

`POST /auth/reset` 400 responses included `reason: "missing"|"used"|"expired"|"mismatch"` â€” revealing authorization state to anyone holding a guessed token. **Fixed:** generic message only (identical to the account-unknown response). Covered by an automated test.

### 17.4 Delete guards hardened (defense-in-depth for the FK migration)

`deleteProvider` / `deleteClient` previously pre-checked only service requests. Added review-count pre-checks (`provider_reviews` + `client_reviews`) returning a specific 409, so post-migration deletes never surface a raw DB constraint error. **Reality check (documented):** reviews are FK-bound to their request with `ON DELETE CASCADE`, so a client/provider with reviews always has â‰¥1 request and the request guard fires first â€” the review guard is unreachable today but costs nothing and protects if the schema ever changes. Automated tests assert the guaranteed behavior (409 with a history-preservation message for both client and provider).

### 17.5 Path-parameter & query validation (requests + catalog routes)

- `GET/DELETE /requests/:id`, `PATCH /requests/:id/status`, and both history routes accepted any string (`Number("abc") â†’ NaN` reaching the DB â†’ raw error â†’ generic 400). **Fixed:** strict positive-integer validation with a clear 400.
- Same class of bug in the catalog controller: `updateCraftCategory`, `deleteCraftCategory`, `updateServiceCategory`, `deleteServiceCategory`, `updatePublicService`, `deletePublicService` (`:id` params) and `listPublicServices`/`createPublicService`/`updatePublicService` (`categoryId`), plus `createCraftCategory`/`createServiceCategory` path equivalents. **Fixed** with the same strict validation; response shapes untouched (no frontend impact). Covered by automated tests (non-numeric request id â†’ 400, non-numeric `categoryId` â†’ 400).

### 17.6 Production CORS posture

Production boot now prints a loud warning when `CORS_ORIGINS` is unset (open CORS) instead of silently accepting any origin. Behavior unchanged (still open when unset â€” set the env var before going live).

### 17.7 Authorization & PII review — SUPERSEDED by Phase 2 (final matrix in §18)

This section documented the pre-Phase-2 restrictions (`role:"user"` denied client/provider/catalog mutations, request create/status/delete, and provider documents). **The owner has since approved the final authorization model (§18): the ONLY difference between Admin and User is Users Management.** All other `role:"user"` restrictions listed here were REMOVED in Phase 2 and are now covered by automated tests (backend 51/51) and browser E2E part 2b.

PII note (now an explicit business decision, 2026-11): the Dashboard is an internal staff tool; non-admin users intentionally see the same business data as admins (client names/phones/addresses, provider details incl. identity documents, requests). Access remains authenticated-only; nothing is exposed outside Dashboard APIs; no secrets are logged.

### 17.8 Test coverage added (backend, real server + DB â€” no mocks)

New automated cases in `tests/auth-recovery.test.cjs` (suite **34/34** at Phase-1 close; grew to **51/51** in Phase 2 — §18):

- reset error leaks no `reason` state
- client with history â†’ delete refused 409; provider with history â†’ delete refused 409
- craft-category create â†’ 201 with correct object shape (upsert regression)
- non-numeric request `:id` â†’ 400; non-numeric history id â†’ 400; non-numeric catalog `categoryId` â†’ 400
- full cleanup verification: no `e2e-` rows remain (verified programmatically each run)

### 17.9 Verification results (this phase)

| Check | Result |
|---|---|
| Backend suite `npm test` | ✅ 34/34 (corrected here — §17.9 previously miscounted 33/33; the suite was 34/34 at Phase-1 close, and is now **51/51** — §18) |
| Angular unit tests `npm test` | âœ… 8/8 |
| Angular production build `npm run build` | âœ… |
| Browser E2E parts 1 / 2 / 2b (re-run after refactors) | âœ… all green (4xx = expected negative assertions) |
| Backend restart (nodemon) with all changes | âœ… boots clean, `/health` 200 |
| Rate limiting under test load | âœ… verified active (429s correctly served during rapid re-runs; tests wait out the window rather than bypassing) |

Not executable this phase (blocked, documented): real revocation end-to-end (needs the tokenVersion migration â€” code path verified + bug fixed), FK RESTRICT behavior (needs its migration â€” app-level equivalents tested), real email delivery (no provider).

### 17.10 Files changed this phase

| File | Why |
|---|---|
| `khedmahub-backend/src/apps/dashboard/controllers/auth.controller.js` | 17.1 (bumpTokenVersion instanceâ†’id, bump-after-success), 17.3 (remove `reason` leak) |
| `khedmahub-backend/src/apps/dashboard/controllers/providers.controller.js` | 17.2 (upsertâ†’create), 17.4 (review-count delete guards) |
| `khedmahub-backend/src/apps/dashboard/controllers/clients.controller.js` | 17.4 (review-count delete guards), 17.7 (PII policy documentation comment) |
| `khedmahub-backend/src/apps/dashboard/controllers/requests.controller.js` | 17.5 (strict `:id` validation on 5 routes) |
| `khedmahub-backend/src/apps/dashboard/controllers/catalog.controller.js` | 17.5 (strict `:id`/`categoryId` validation on 8 handlers) |
| `khedmahub-backend/src/app.js` | 17.6 (production CORS warning) |
| `khedmahub-backend/tests/auth-recovery.test.cjs` | 17.8 (13 new cases; shared DB setup; residual-verification) |
| `khedmahub-backend/package.json` | (prior phase) `npm test` script â€” unchanged this phase |
| `khedmahub-backend/migrations/MIGRATION-REVIEW.md` | **new** â€” full review of both prepared migrations (risks, order, rollback, verification) |
| `PRODUCTION-READINESS-REPORT.md` | Â§17 + findings table #31â€“38 + Â§12/Â§13 updates |

No schema, data, or frontend design changes were made in this phase; the Angular app's production build and unit tests confirm zero regressions.

---

*All work is uncommitted (per instructions). Nothing was pushed, deployed, or destructively migrated; no business records were deleted; isolated `e2e-` test records were fully cleaned up (residual = 0). Screenshot evidence: mobile AR/RTL screenshots and browser captures on the local machine (paths redacted for publication â€” desktop EN/AR flows).*

---

## 18. Phase 2 - Final Authorization Alignment & Production Readiness Closure (2026-11-13)

### 18.1 Final authorization matrix (owner-approved, 2026-11) - IMPLEMENTED & VERIFIED

The owner's final business rule: **the ONLY permission difference between Admin and User is Users Management.** No third role, no new permission system.

| Capability | Admin | User |
|---|---|---|
| Login, `/auth/me`, recovery flow | YES | YES |
| Users Management nav item | YES | NO - hidden |
| Users page via direct URL | YES | NO - redirected to `/dashboard` |
| Users CRUD APIs (`/auth/users` GET/POST/PUT/DELETE, incl. self-role-elevation) | YES | NO - 403 (verified live) |
| Client management (create/update/delete) | YES | YES |
| Provider management (create/delete, approve/reject/block/unblock) | YES | YES |
| Provider identity documents | YES | YES |
| Catalog management (craft/service categories, public services mutations) | YES | YES |
| Requests management (create/delete) + status changes | YES | YES |
| Dashboard statistics | YES | YES |

**Backend changes (role checks removed from 4 route files; `requireDashboardRole` now used ONLY in `auth.routes.js` for `/users` CRUD):**
- `clients.routes.js` - POST/DELETE opened to all authenticated users.
- `providers.routes.js` - create, approve/reject/block/unblock, delete, document GET opened.
- `catalog.routes.js` - all mutations opened.
- `requests.routes.js` - POST / PATCH status / DELETE opened.

Each route file now carries a comment documenting the final authorization model (owner-approved 2026-11).

**Frontend: verified, NO changes needed.** `app.component.ts` `navItems` already filters `users` for non-admins; `auth.guard.ts` `adminOnlyGuard` already redirects `/users` to `/dashboard`; feature pages have no role-gated buttons, so full CRUD UI works for users once the backend allows it.

### 18.2 Phase 2 test results (actual)

| Suite | Result |
|---|---|
| Backend suite `npm test` (real server + DB, no mocks) | PASS **51/51** - 34 prior + 17 new (authorization matrix x14: user 403 on all `/auth/users` verbs incl. self-elevation; user allowed on client/provider/document/block/unblock/request/status/stats/catalog; self-cleanup via API) + 3 path/query validation cases re-run |
| Angular unit tests `npm test` | PASS 8/8 (4 files) |
| Angular production build `npm run build` | PASS green (same 2 pre-existing SCSS budget warnings, non-blocking) |
| Browser E2E part 1 (login, users CRUD UI, typed-email delete) | PASS green |
| Browser E2E part 2 (auth, clients, providers CRUD + actions, requests + transitions, pagination, 409 delete-guards) | PASS green (all 4xx are expected negative assertions) |
| Browser E2E part 2b - rewritten for the final matrix | PASS all green: user 403 x4 on `/auth/users` (incl. self-role-elevation PUT/DELETE); user allowed: client create/delete, provider create/block/unblock/document, request create/status/stats/delete, craft create/delete; UI: Users nav hidden for user, direct `/users` URL redirected to `/dashboard`, logout goes to `/login?returnUrl=%2Fdashboard` |
| Test-data hygiene | PASS zero `e2e-` residue across all tables; real business data intact (clients 4, providers 8, requests 9, admins 4) |
| Rate limits | PASS never weakened; tests wait out the shared 30/10-min auth window instead |

One part-2b failure occurred mid-development (request created against an already-deleted client gave 400); it was a test-script ordering bug, fixed and re-run green - the backend behaved correctly throughout.

### 18.3 Resend email integration - PREPARED, NOT ACTIVATED

- `.env.example` documents **Option A - Resend (preferred)**: `RESEND_API_KEY`, `MAIL_FROM` (verified domain required), with the integration point named precisely: the `issueOtp(...)` call site in `forgotPassword` (`src/apps/dashboard/controllers/auth.controller.js`).
- Still server-enforced regardless of provider: OTP expiry, 5-attempt lockout, 60s resend cooldown, single-use reset authorization, generic responses (no account enumeration), no OTP in production responses.
- **Delivery remains BLOCKED until** the owner creates a Resend account + verifies a sending domain, fills the two env vars, and one real delivery is tested end-to-end (a successful provider response is required before any claim of working delivery). No credentials invented; nothing purchased or activated.

### 18.4 Migrations - reviewed, NOT executed (execution plan added)

- Both migrations re-verified against the live DB on **2026-11-13**: all 7 FK constraint names in `2026-11-11-fk-delete-policy.sql` match the live schema exactly (same names, same columns, currently all CASCADE); `admins.tokenVersion` does not exist yet.
- [`MIGRATION-REVIEW.md`](../database/MIGRATION-REVIEW.md) now contains a step-by-step **execution plan**: pre-flight backup + state snapshot, run token-version first (sub-second, safe live), FK migration second (short maintenance window), post-verification queries, rollback/abort procedures, and an explicit owner-approval checklist. (Path at the time: `khedmahub-backend/migrations/MIGRATION-REVIEW.md`; relocated 2026-11-14 to `docs/database/`.)
- **STOPPED before execution** per instructions; nothing destructive was run.

### 18.5 Phase 2 files changed

| File | Why |
|---|---|
| `khedmahub-backend/src/apps/dashboard/routes/clients.routes.js` | role checks removed (final matrix) + model comment |
| `khedmahub-backend/src/apps/dashboard/routes/providers.routes.js` | role checks removed (create/actions/delete/document) + model comment |
| `khedmahub-backend/src/apps/dashboard/routes/catalog.routes.js` | role checks removed (all mutations) + model comment |
| `khedmahub-backend/src/apps/dashboard/routes/requests.routes.js` | role checks removed (POST/PATCH status/DELETE) + model comment |
| `khedmahub-backend/tests/auth-recovery.test.cjs` | authorization-matrix section added (suite 51 cases) + matrix cleanup safety net |
| `khedmahub-backend/.env.example` | Resend documented as preferred provider + integration point |
| `khedmahub-backend/migrations/MIGRATION-REVIEW.md` | execution plan (owner-approval checklist, rollback, verification) |
| `PRODUCTION-READINESS-REPORT.md` | sections 10/12/13/16/17.7 reconciled + section 18 added |
| Browser E2E `e2e-part2b.mjs` | rewritten: final matrix + UI nav/URL/logout checks |

Frontend code: **unchanged** (verified correct as-is).

### 18.6 Deployment requirements (tiered)

**Critical - required before public deployment (blockers):**
1. Resend account + verified sending domain + `RESEND_API_KEY`/`MAIL_FROM` in production env + one real successful delivery test (recovery is otherwise unusable in production).
2. Owner approval + execution of the two prepared migrations (order + plan in [`MIGRATION-REVIEW.md`](../database/MIGRATION-REVIEW.md)).
3. Production secrets: real `JWT_SECRET_DASHBOARD` (at least 24 chars, freshly generated, never the dev value), `DB_*` credentials; `.env` never committed/shipped.
4. `CORS_ORIGINS` set to the exact dashboard origin (unset = open CORS - a loud boot warning exists).
5. HTTPS termination + hosting config (nginx reverse proxy with `TRUST_PROXY=true` so rate limiting sees real IPs).
6. Database backup schedule established and tested before go-live.

**Recommended - strongly advised shortly after launch:**
1. CI wiring for the backend suite (51 cases) + Angular tests/build on every push.
2. Error monitoring (e.g. Sentry or structured log shipping) + log retention.
3. Shorten `JWT_EXPIRES_IN` (with tokenVersion revocation live, 30d is generous; 1-7d is reasonable).
4. MySQL TLS if the DB is not on the same host.
5. Delete the stray root `ses_*.json` artifact.

**Optional - future improvements:**
1. Audit-log table for destructive dashboard actions (who deleted what, when).
2. Password rotation reminders / forced re-login UX on revocation.
3. Rotate the production admin account's password after go-live (optional hygiene; account email redacted for publication).

### 18.7 Final readiness

**~90% production-ready.** Evidence: the 18.2 test table (backend 51/51 real-server+DB, Angular 8/8, build green, E2E green incl. the full authorization matrix in browser), zero test residue, migrations fully reviewed with an execution plan, and every prior-phase security fix re-verified in the suite. The remaining ~10% is exactly: email credentials + one real delivery test, migration execution (owner approval), and CI wiring - all external/owner actions; no code debt identified in the audited surface.


---

## 19. Phase 3 - Pre-Production Audit & Deployment Preparation (2026-11-13)

Audit-only phase: independent inspection of Git integrity, production configuration, secrets, dependencies, auth implementation, migrations, and email readiness. **No deployments, no migrations, no commits, no infra changes, nothing deleted.** Supporting documents created this phase: `DEPLOYMENT-PLAN.md`, `PRODUCTION-ENVIRONMENT.md`, `DATABASE-MIGRATION-RUNBOOK.md`, `PRODUCTION-SMOKE-TESTS.md`, and a proposed test-only CI workflow (`.github/workflows/ci-tests.yml` - marked in-file as proposed; not active until committed — *since committed and active, see §19.6 note below*).

### 19.1 Git & repository integrity (most significant finding)

> **Resolved 2026-11-13:** the full tree was committed as `d0767fb` ("preserve complete KhedmaHub project baseline") and pushed to `origin/chore/khedmahub-dashboard-review`. The original findings are preserved below as the historical record.

- Branch `chore/khedmahub-dashboard-review` has **exactly one commit** (`aec5fb7 "Initial commit"`), which tracks the **old** paths `eldakrory-backend/` (76 files) + `eldakrory-dashboard/` (68 files).
- The entire current codebase (`khedmahub-backend/`, `khedmahub-dashboard/`, all Phase reports) is **untracked**. The "149 uncommitted changes" = 144 old-path deletions (directory renamed on disk, never committed) + 5 untracked top-level entries. **No modified/staged files exist** - the working product exists only on this machine, with no off-machine backup.
- Tracking: `origin` = `github.com/seifosamaaa/KhedmaHub` (main @ aec5fb7). No stash. No unexpected or unexplained changes found beyond this structure.
- `ses_e8b3d262effe3cxu4ekcacf5op.json` (root, ~4 KB): Resend SDK-style artifact (top-level shape `info` + `messages[]`; values not inspected further). **Untracked and ignored** (root `.gitignore` line 2: `ses_*.json`). It never entered Git history, so there is no historical exposure; retention is a hygiene issue only. Recommendation: owner may delete it after confirming it is not needed by their own tooling; deletion was NOT performed (not authorized this phase).
- Sensitive-file scan (all repo files excluding `node_modules/.git/dist/.angular`): **no `.env` tracked, no SQL dumps, no logs, no certificates/keys, no CSV archives** anywhere; the only `.sql` files are the two prepared migrations. Backend `.env` exists on disk but is gitignored by `khedmahub-backend/.gitignore` (verified content). **No secret values were read or printed.**
- Gitignore gap (pre-commit task): root `.gitignore` covers only `ses_*.json`; add root-level `.env`, `node_modules/`, `*.log`, `dist/` before the first commit of the new tree (defense-in-depth; package-level ignores already cover backend `.env` and dashboard `dist`).

### 19.2 Dependency vulnerability audit (`npm audit --omit=dev`, 2026-11-13)

> **Superseded 2026-11-14 (Phase 5):** all advisories below were remediated with in-range updates — backend 10 → **2 moderate** (accepted, verified unreachable `uuid` chain), dashboard 9 high → **0 vulnerabilities**. Verified by re-run audits plus backend tests 51/51 and dashboard tests 8/8 + production build. Full detail: [`../security/PHASE-5-SECURITY-AND-DEMO-ARCHITECTURE-REPORT.md`](../security/PHASE-5-SECURITY-AND-DEMO-ARCHITECTURE-REPORT.md) §2–§6. The audit snapshot below is retained as the historical "before" state.

**Backend: 10 advisories (1 critical, 5 high, 4 moderate) - all have available fixes** (`npm audit fix` / dependency updates; NOT run - would modify package-lock):

| Severity | Package | Issue |
|---|---|---|
| CRITICAL | `proxy-addr` | IP spoofing via IPv4-mapped IPv6 trust subnet (relevant only with `TRUST_PROXY=true`) |
| HIGH | `mysql2` | auth-plugin downgrade can leak plaintext credentials; zlib decompression-bomb DoS |
| HIGH | `sequelize` | SQL injection via JSON column cast type (JSON columns not used by this app's models - likely unreachable, still patch) |
| HIGH | `path-to-regexp` | ReDoS / DoS via route patterns (Express 5 dependency) |
| HIGH | `body-parser` | DoS via trailing bytes / disabled size enforcement |
| HIGH | `lodash` | code injection via `_.template`, prototype pollution (transitive) |
| MODERATE | `dottie`, `moment`, `qs`, `uuid` | prototype pollution / path traversal / DoS (transitive) |

**Dashboard: 9 high advisories** - dominated by Angular framework advisories (`@angular/core|common|compiler|router` XSS/DoS classes) plus build-time tools (`postcss`, `source-map-js`, `nanoid`). Angular is on v21.0.0; fixes require a framework upgrade (risky pre-launch) - **recommendation: patch backend deps before launch (safe, non-breaking patch-level updates), schedule the Angular upgrade as an early post-launch task**. Most Angular advisories affect SSR/transfer-cache/i18n edge paths this SPA does not use (no SSR, no `HttpTransferCache`), reducing practical exposure - documented honestly rather than dismissed.

### 19.3 Security findings (this phase, severity-rated)

| Severity | Finding | Status / recommendation |
|---|---|---|
| HIGH | Dev DB connects as `root` with `GRANT OPTION` (verified via `SHOW GRANTS`) | Must NOT carry to production: create a dedicated least-privilege app user (SELECT/INSERT/UPDATE/DELETE on the app schema only) - in DEPLOYMENT-PLAN section 4 |
| HIGH | DB connection uses no TLS (dev, `Ssl_cipher` empty) | Required only if app/DB ever split across hosts; localhost-only deployment makes this acceptable at launch |
| MEDIUM | OTP store is **in-memory** (`Map` in `src/utils/otp_store.js`) | Server restart wipes pending OTPs; single-instance only. Acceptable for launch (recovery UX: user just requests a new code); multi-instance deployment would need Redis - documented, no change now |
| MEDIUM | `JWT_SECRET_CLIENT`/`JWT_SECRET_PROVIDER` remain dead env names (removed apps) | Omit from production env; cosmetic |
| LOW | Dashboard auth state in `localStorage` (token + role) | Standard SPA pattern; XSS-protected by Angular sanitization; CSP header recommended as hardening (nginx add-on, optional) |
| LOW | No `Strict-Transport-Security` or `Content-Security-Policy` headers in app-level middleware | Add HSTS+CSP at the nginx layer at deploy time (in the deployment checklist); app-level set is otherwise good (nosniff/DENY/Referrer-Policy/Permissions-Policy verified) |
| INFO | PII access for `role:"user"` (clients incl. addresses, provider documents) is the owner-approved business model | Documented mitigation options for owner review: audit-log table for destructive actions; optional field-level redaction later if compliance requires - no model change (explicitly not authorized) |
| INFO | `package.json` has no `engines` field | Recommend `"engines": {"node": ">=20"}` (verified on Node 22.18) |

**Auth implementation independently re-verified this phase:** `/auth/users` admin-only via `requireDashboardRole(["admin"])` on all four verbs; JWT HS256 pinned (`jwt.js`); tokenVersion graceful-degradation logic intact; password policy complete (8-72, upper/lower/digit/special/no-whitespace, common-password blocklist incl. the real `Admin12345`); auth limiter 30/10-min on login/forgot/verify-reset/reset only; forgotPassword is enumeration-safe (identical generic response, 429 cooldown with `retryAfter`, `devOtp` only outside production); reset authorization single-use, account-bound, 10-min TTL; central error handler masks 4xx internals and all 5xx in production. No SQL injection surface (Sequelize parameterized queries throughout; no raw string interpolation found). No file-upload endpoints exist (documents are URL/path records - nothing to validate yet).

**Production config posture verified:** `NODE_ENV=production` enforced rails (fail-fast on missing `DB_NAME`/`DB_USER`/`JWT_SECRET_DASHBOARD`; JWT under 24 chars refuses boot; `AUTO_SEED` and `DB_SYNC_ALTER` force-ignored; open-CORS loud warning); graceful shutdown (SIGTERM/SIGINT then server.close then sequelize.close, 10 s force-exit); JSON body limit 1 MB; global limiter 300/min + per-route auth limiter; pool max 10; health endpoint checks DB. Dashboard bundle contains no `localhost` strings (grep of `dist/`) and no secrets (no env compiled into the SPA).

### 19.4 Phase 3 verification runs (evidence)

| Check | Result |
|---|---|
| Backend suite re-run (independent of Phase 2 claim) | PASS **51/51** (2026-11-13) |
| Angular unit tests re-run | PASS **8/8** (4 files) |
| Post-suite DB hygiene | PASS zero `e2e-` residue; real data intact (4 clients / 8 providers / 9 requests / 4 admins) |
| `npm audit --omit=dev` both packages | WARN 10 backend + 9 dashboard advisories (19.2; fixes identified, not applied) |
| `SHOW GRANTS`, `VERSION()`, `Ssl_cipher`, FK/tokenVersion schema re-check | done read-only; results in 19.3 + 19.5 |

### 19.5 Migration & email status (unchanged, re-stated precisely)

- **Migrations:** both remain PREPARED then REVIEWED then **NOT approved / NOT executed / NOT verified**. Re-verified live 2026-11-13: 7/7 FK constraint names match the live MariaDB 10.4 schema (all currently CASCADE); `admins.tokenVersion` absent. `DATABASE-MIGRATION-RUNBOOK.md` added: backup + integrity-verification procedure, execution order (token-version then FK policy - order unchanged and re-validated), post-checks, smoke tests, abort/rollback criteria, monitoring.
- **Resend:** implementation still NOT present in code (integration point documented: the `issueOtp` call site in `forgotPassword`). Activation checklist (account, verified domain, DNS, env vars, restart, real test email, full workflow test, failure-behavior check) is in section 18.3 of this report and [`PRODUCTION-ENVIRONMENT.md`](../architecture/PRODUCTION-ENVIRONMENT.md). **No delivery has been tested; nothing activated.**

### 19.6 CI/CD & release gates

- **Existing automation: none.** No `.github/workflows` in the repository (only `node_modules` sub-package metadata noise - not workflows).
- Proposed: `.github/workflows/ci-tests.yml` - three jobs (backend suite against an ephemeral MySQL service container; Angular tests + production build; `npm audit` advisory job). **Test-only, zero deploy capability, clearly marked as proposed in-file.** ~~Not committed, therefore not active.~~ → **Update 2026-11-14: the workflow is now committed (in `d0767fb`) and active on GitHub for pushes/PRs on this branch.**
- Recommended release gates (no auto-deploy): CI green on the PR, owner-approved merge, manual migration step per runbook, manual deploy per DEPLOYMENT-PLAN section 3, smoke tests per PRODUCTION-SMOKE-TESTS.md. Branch protection on `main` (require PR + passing CI) recommended once the tree is committed.

### 19.7 Updated readiness

**~90% production-ready at the application level (unchanged) - but repo-integrity and dependency findings shift deployment risk:**

- Application code, auth, and tests: verified today (51/51, 8/8, build green, audit findings documented).
- **New critical pre-deployment items:** (1) commit the entire untracked codebase (owner approval - currently zero off-machine backup of all work); (2) patch the 10 backend dependency advisories (all fixable, mostly patch-level); (3) dedicated DB app user for production (never root).
- Unchanged externals: Resend credentials + real delivery test; migration execution approval; CI adoption decision.

The safest next step remains: **owner approves one commit of the current tree, then patch backend deps, then approve and run migrations per runbook, then configure Resend, then deploy per the deployment plan.** → **Update 2026-11-14:** the commit step is done (`d0767fb`); backend deps were patched in Phase 5; migrations and Resend remain pending owner approval; deployment direction has moved to the $0 free-tier evaluation (see [`../deployment/DEPLOYMENT-PLAN.md`](../deployment/DEPLOYMENT-PLAN.md) §1a).
