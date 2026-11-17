# KhedmaHub — Phase 5 Report
## Dependency Security Remediation & Portfolio Demo Architecture

**Date:** 2026-11-14
**Branch:** `chore/khedmahub-dashboard-review` (pushed, see §1)
**Scope:** Dependency security audit + remediation (backend & dashboard), and documentation-only design for the future Portfolio Demo deployment.
**Status labels used throughout:** ✅ **Implemented & Verified** — 🟦 **Prepared (design/docs only, not implemented)** — 🟨 **Recommended** — 🟥 **Blocked pending owner approval**

---

## 1. Push Verification Result — ✅ Implemented & Verified

All pre-push checks passed before pushing:

| Check | Result |
|---|---|
| Current branch | `chore/khedmahub-dashboard-review` |
| Local HEAD before push | `d0767fb` — `chore: preserve complete KhedmaHub project baseline` |
| Remote | `origin` → `https://github.com/seifosamaaa/KhedmaHub.git` (private) |
| Working tree | Clean (0 staged, 0 unstaged entries) |
| Tracked `.env` files | None (`.env.example` files remain tracked, as intended) |
| Secret-pattern scan of HEAD tree | Clean (ReSend `re_*`, `sk-*`, AWS `AKIA*`, GitHub `ghp_*`, Slack tokens, PEM/PRIVATE key blocks — all scanned, none found; values never printed) |
| DB dumps / backups / key / cert / log files | None tracked |
| `node_modules` / `dist` / `.angular` | None tracked |

**Push executed:**

```
git push -u origin chore/khedmahub-dashboard-review
* [new branch]      chore/khedmahub-dashboard-review -> chore/khedmahub-dashboard-review
```

**Post-push verification:**

| Ref | Value |
|---|---|
| `refs/heads/chore/khedmahub-dashboard-review` (remote) | `d0767fbff73469c5ef4efdf7b070327f69994955` |
| Local `origin/chore/khedmahub-dashboard-review` | `d0767fbff73469c5ef4efdf7b070327f69994955` (match) |
| Remote `main` | `aec5fb7d369e452717e86d6f3ea935b5493b5122` (**untouched**, no merge) |

No force push, no amend, no additional commits, no visibility change. GitHub suggested a PR URL; no PR was created.

> ⚠️ **Note:** Per the phase constraints ("no additional commits after the initial push"), **all Phase 5 changes below are uncommitted** in the working tree. Current modified files: `khedmahub-backend/package.json`, `khedmahub-backend/package-lock.json`, `khedmahub-dashboard/package.json`, `khedmahub-dashboard/package-lock.json` (+ this report). Committing them requires owner approval (see §15).

---

## 2. Dependency Audit Findings — BEFORE Changes — ✅ Implemented & Verified

Fresh audits were run (previous findings were not assumed).

### 2.1 Backend (`khedmahub-backend`) — `npm audit --omit=dev`

**Total: 10 advisories — 1 critical, 5 high, 4 moderate.**

| Package | Installed | Vulnerable range | Patched in | Dep path | Severity | Advisory | Actual exposure |
|---|---|---|---|---|---|---|---|
| `proxy-addr` | 2.0.7 | ≥1.1.0 <2.0.8 | 2.0.8 | `express → proxy-addr` | **Critical** | GHSA-jqcg-44mw-7w3h | IP spoofing via untrusted proxy header handling; relevant (Express app behind proxy uses TRUST_PROXY) |
| `mysql2` | 3.16.0 | <3.22.0 | 3.22.0+ | direct dep | **High** | GHSA-3f6p-5ww8-9rcr | MySQL injection/DoS class issue; relevant (primary DB driver) |
| `mysql2` | 3.16.0 | ≤3.23.0 | 3.24.x | direct dep | Moderate | GHSA-rgwj-5xj2-c3m3 | DoS via crafted connection params |
| `path-to-regexp` | 8.3.0 | ≥8.0.0 <8.4.0 | 8.4.x | `express → router → path-to-regexp` | **High** | GHSA-j3q9-mxjg-w52f | ReDoS in route matching — relevant (all Express routes) |
| `path-to-regexp` | 8.3.0 | ≥8.0.0 <8.4.0 | 8.4.x | same | Moderate | GHSA-27v5-c462-wpq7 | Backtracking DoS |
| `body-parser` | 2.2.2 | ≥2.0.0 <2.4.0 | 2.4.0 | `express → body-parser` | **High** | GHSA-27r3-jxmh-p828 | DoS via crafted request body |
| `body-parser` | 2.2.2 | ≥2.0.0 <2.3.0 | 2.3.0+ | same | Low | GHSA-v422-hmwv-36x6 | DoS |
| `lodash` | 4.17.21 | ≤4.17.23 | 4.18.x | `sequelize → lodash` | **High** | GHSA-r5fr-rjxr-66jc | Prototype-pollution/DoS class; indirect but reachable via Sequelize |
| `lodash` | 4.17.21 | ≤4.17.22 | 4.17.23+ | same | Moderate | GHSA-xxjr-mmjv-4gpg | Command injection class |
| `moment` | 2.30.1 | ≥2.29.2 <2.31.0 | 2.31.0 | `moment-timezone → moment`, `sequelize → moment` | Moderate | GHSA-4p3w-j4w9-5jqw | Path traversal / ReDoS class |
| `dottie` | 2.0.6 | ≥2.0.4 ≤2.0.6 | 2.0.7 | `sequelize → dottie` | Moderate | GHSA-r5mx-6wc6-7h9w | Prototype pollution in nested-key parsing |
| `qs` | 6.14.1 | 2.2.5–6.16.0 | 6.17.x | `express → qs`, `body-parser → qs` | Low | GHSA-w7fw-mjwx-w883 | Query-parser DoS |

### 2.2 Dashboard (`khedmahub-dashboard`) — `npm audit --omit=dev`

**Total: 9 advisories — all high.**

| Package | Installed | Severity | Advisory titles (GHSA) |
|---|---|---|---|
| `@angular/core` | 21.0.6 | High | GHSA-prjf-86w9-mfqv, GHSA-g93w-mfhg-p222, GHSA-jrmj-c5cx-3cw6, GHSA-rgjc-h3x7-9mwg, GHSA-jj27-h5hq-8x99 (+ moderates) |
| `@angular/common` | 21.0.6 | High | DoS via OOM in `formatDate` (GHSA-48r7-hpm6-gfxm); weak 32-bit cache-key hashing in `HttpTransferCache` → cross-request data leakage / state poisoning (GHSA-39pv-4j6c-2g6v); DoS via OOM in number formatting (GHSA-p3vc-36g9-x9gr); info leak via default caching of credentialed requests (GHSA-q6f4-qqrg-jv6x); cache-key ambiguity → response reuse (GHSA-jhpw-976m-542j) |
| `@angular/compiler` | 21.0.6 | High | GHSA-g93w-mfhg-p222, GHSA-jrmj-c5cx-3cw6, GHSA-jj27-h5hq-8x99 |
| `@angular/forms` | 21.0.6 | High (via peer family) | resolved with family update |
| `@angular/platform-browser` | 21.0.6 | High (via peer family) | resolved with family update |
| `@angular/router` | 21.0.6 | High | GHSA-ff3f-86qr-9cv3, GHSA-62vg-58rm-qff7 |
| `nanoid` (nested transitive) | <3.3.10 | High | GHSA-28wg-ghj8-5hjv, GHSA-2v37-7h3g-55p8, GHSA-xwg4-73v4-xw9w (predictable middle values / information exposure) |
| `postcss` | 8.5.32 | High + Moderate | GHSA-6g55-p6wh-862q, GHSA-qx2v-qp2m-jg93 (line-return parsing → failed lint/postcss) |

**Relevance:** the Angular advisories include real XSS (`@angular/core/compiler` sanitization bypasses) and cross-request cache-poisoning (`HttpTransferCache`) issues — directly relevant to a browser dashboard.

---

## 3. Dependency Updates Performed — ✅ Implemented & Verified

Policy: **minimal, in-range updates only.** No `npm audit fix --force`, no `--force` installs, no major upgrades.

### 3.1 Backend

| Change | Version |
|---|---|
| Direct: `mysql2` | 3.16.0 → **3.24.6** (in-range `^3.16.0`) |
| Direct: `sequelize` | 6.37.7 → **6.37.8** (in-range `^6.37.7`; includes new `ALLOWED_CAST_TYPES` JSON-cast SQLi fix) |
| Transitive updates (`npm update`): `proxy-addr` | 2.0.7 → **2.0.8** |
| `path-to-regexp` | 8.3.0 → **8.4.2** |
| `body-parser` | 2.2.2 → **2.4.0** |
| `qs` | 6.14.1 → **6.17.1** |
| `lodash` | 4.17.21 → **4.18.1** |
| `moment` | 2.30.1 → **2.31.0** |
| `dottie` | 2.0.6 → **2.0.7** |
| Dev-chain (full audit cleanup): `brace-expansion`, `minimatch`, `picomatch` | → 1.1.22 / 3.1.5 / 2.3.2 (all in-range) |

All updates are patch/minor within existing semver ranges — no breaking changes introduced. Stack compatibility verified: Express 5, Sequelize 6, MySQL/MariaDB drivers unchanged in major version.

### 3.2 Dashboard

`npm update` alone did not move the Angular family (lockfile/peer constraints). The correct mechanism, `npx ng update @angular/core@21.2 @angular/cli@21.2`, was attempted but blocked by (a) its clean-tree requirement (untenable this phase — no commits allowed) and (b) an npm crash (see below). The Angular upgrade is **minor** (21.0.6 → 21.2.26), not major — fully within the allowed `^21` range.

| Change | Version |
|---|---|
| `@angular/core`, `common`, `compiler`, `compiler-cli`, `forms`, `platform-browser`, `router` | 21.0.6 → **21.2.26** (all advisories patched ≥21.2.20) |
| `@angular/build`, `@angular/cli` | 21.0.4 / 21.2.30 → **21.2.30** |
| `postcss` | 8.5.32 → **8.5.33** |
| `nanoid` (nested transitive removed) | vulnerable copy eliminated; top-level 3.3.20 (patched) |
| `zone.js` | 0.16.0 → **0.16.3** (in-range `^0.16.0`) |
| `tailwindcss` / `@tailwindcss/*` | 4.1.18 → **4.3.5** (in-range `^4.1.18`, resolved during lockfile regen) |
| `typescript` | **unchanged** at 5.9.3 (`~5.9.2` — no drift) |
| `@ngx-translate/*` | **unchanged** at 17.0.0 |
| `rxjs` | **unchanged** at 7.8.2 |

Because the lockfile still pinned the old exact-peer Angular family while `package.json` demanded `^21.2.26`, npm could not replace the family atomically. The lockfile was **regenerated from scratch** (backed up first to a local temp backup file outside the repository — path redacted for publication) and `node_modules` was deleted and freshly installed. Version drift vs. backup was diffed programmatically: the 248 differing entries are the Angular family, in-range build tooling refresh (esbuild 0.26→0.28, rollup 4.55→4.68, rolldown beta→rc, babel patch bumps, lightningcss 1.30→1.33, sass 1.93→1.97, vitest 4.0→4.1, vite 7.2→7.3) and their platform binaries — **no major bumps, no unexpected packages added**.

### 3.3 Tooling note (machine-level, reversible)

npm 10.9.3 crashed repeatedly with `TypeError: Cannot read properties of null (reading 'edgesOut')` in Arborist `#loadPeerSet` when resolving Angular's exact-peer graph — a known npm 10.x bug, not a project defect. npm@12 (latest) requires Node > 22.18 (installed Node is 22.18.0), so **npm was upgraded globally to 11.6.2** (compatible: `^20.17.0 || >=22.9.0`). This is a machine-level tooling change, not a repository change; it can be reverted at any time.

---

## 4. Dependency Audit Results — AFTER Changes — ✅ Implemented & Verified

| Scope | Before | After |
|---|---|---|
| Backend (`npm audit --omit=dev`) | 10 advisories (1 critical, 5 high, 4 moderate) | **2 moderate** (accepted — §6) |
| Backend (`npm audit` full, incl. dev) | 5 advisories (3 high, 2 moderate) | **2 moderate** (same accepted chain) |
| Dashboard (`npm audit --omit=dev`) | 9 advisories (all high) | **0 vulnerabilities** |
| Dashboard (`npm audit` full, incl. dev) | 9 high | **16 moderate, all dev-only** (accepted — §6) |

## 5. Tests and Build Results — ✅ Implemented & Verified

| Check | Result |
|---|---|
| Backend test suite (`khedmahub-backend/tests/auth-recovery.test.cjs`) after updates | **51 passed, 0 failed** (re-run twice: after production-dep updates and after dev-chain updates) |
| Backend dev-chain cleanup verification | Fresh full audit + tests re-run — green |
| Dashboard unit tests (`npm test`, Vitest) on Angular 21.2.26 | **8 passed, 8 passed** (4 test files, all green) |
| Dashboard production build (`npm run build`) on Angular 21.2.26 | **Succeeded** (exit 0, bundle generated). Only **pre-existing, non-blocking budget warnings** (initial bundle 518.35 kB vs 500 kB budget; 7 per-component SCSS budgets) — these warnings existed before the upgrade and are not regressions |
| TypeScript | 5.9.3 unchanged; compilation included in build — green |

---

## 6. Remaining Vulnerabilities and Accepted Risks — ✅ Analyzed & Documented

### 6.1 Backend: `uuid@8.3.2` — 2 moderate — **Accepted (verified unreachable)**

- **Advisory:** GHSA-w5hq-g745-h8pq — "uuid: Missing buffer bounds check in v3/v5/v6 when `buf` is provided" (fixed in uuid ≥11.1.1).
- **Constraint:** `uuid` is pinned by Sequelize 6.37.8 (`uuid@^8.3.2`). npm's only suggested fix is **downgrading Sequelize to 3.30.0** — a semver-major regression that would break the entire data layer. Rejected as unsafe.
- **Exposure analysis (verified in Sequelize 6.37.8 source):** Sequelize calls only `uuid.v1()` and `uuid.v4()` (`lib/dialects/abstract/query-generator.js`, `lib/utils.js`). The vulnerable code paths — `uuid.v3()`, `uuid.v5()`, and `v6/v7()` with an explicit `buf` argument — are **never invoked** by the application or by Sequelize v6.
- **Residual risk:** effectively nil for this application; re-evaluate when Sequelize ships a uuid bump (v6.37.x line) or a major migration window opens.

### 6.2 Dashboard: 16 moderate — **Accepted (dev toolchain only)**

- All 16 are in the **dev-only** dependency chain of `@angular/cli@21.2.30` (`pacote → sigstore/tuf-js/make-fetch-happen/npm-registry-fetch/cacache/glob/ignore-walk/npm-packlist/minimatch/@npmcli/*`).
- npm's only offered "fix" is **downgrading `@angular/cli` to 17.3.17** — a semver-major downgrade of the build toolchain (rejected: it would also require downgrading the entire Angular 21 family).
- None of these packages ship in the production bundle (`dist/`); they affect only local build-time tooling. They will be cleared by future Angular CLI minor releases.

> The project is **not claimed to be "vulnerability-free"**: the honest statement is *0 vulnerabilities in shipped/production dependencies; 2 moderate accepted-and-unreachable (backend runtime), 16 moderate accepted dev-toolchain-only (dashboard)*.

---

## 7. Proposed Demo Architecture — 🟦 Prepared (design only, not implemented)

**Goal:** a public, always-on demo of the real application for recruiters/HR/interviewers, using **fictional data only**, isolated from all real environments.

### 7.1 Components (unchanged product surface)

| Layer | Proposal |
|---|---|
| Angular 21 Dashboard | Production build (`ng build`) served as **static files by nginx** (fast, cheap, cacheable) |
| Express 5 API | Node process managed by **systemd** (or PM2) behind nginx reverse proxy (`/api` → `127.0.0.1:4000`) |
| MySQL/MariaDB | A **dedicated demo database** on the same small VPS (see §8) |
| Auth | Existing HS256 JWT + `tokenVersion` revocation, unchanged; two roles preserved exactly |
| i18n / RTL | Unchanged — English/Arabic with RTL/LTR support ships as-is (a genuine differentiator for reviewers) |

### 7.2 What is deliberately **not** part of the demo

- No Client App / Provider App (permanently removed — not reintroduced).
- No real customers, providers, or business data — ever.
- No production SaaS features (real email delivery, payments, monitoring beyond basics).

### 7.3 Two-role authorization model (preserved, verified)

- **Admin:** full dashboard access + **Users Management**.
- **User:** all normal business sections (clients, providers, provider documents, catalog, craft categories, requests, request statuses, statistics) — **no Users Management**.
- The demo demonstrates this boundary live: logging in as Demo User and attempting Users Management should show the existing deny behavior. No new roles, no permission changes.

### 7.4 Recruiter experience flow

1. Open public demo URL → real Angular dashboard (login screen).
2. Login screen / README shows clearly labeled **demo credentials** (fictional accounts).
3. Recruiter explores the real dashboard backed by the real API and a real MySQL database seeded with realistic fictional data.
4. Refresh/revisit works; destructive experiments are repaired by the reset strategy (§11).

---

## 8. Demo Database Isolation Strategy — 🟦 Prepared (mandatory design)

**Principle: the demo DB is a standalone database on the demo server, reachable only by the demo API. It shares nothing with the development DB (`dakrory_backend`) or any real data.**

| Control | Design |
|---|---|
| Separate database | `khedmahub_demo` — a distinct schema on the demo VPS's MariaDB/MySQL instance (or a separate instance if preferred) |
| Separate credentials | Dedicated DB user `khedmahub_demo_app` with grants **only** on `khedmahub_demo` (`GRANT ALL ON khedmahub_demo.*`), no global privileges |
| Network | MySQL binds to `127.0.0.1` (or private network only); **never** exposed publicly; firewall (ufw) allows only 80/443/SSH |
| Separate env file | Demo `.env` exists only on the demo server, with `DB_NAME=khedmahub_demo`, its own `JWT_SECRET_DASHBOARD` (freshly generated, ≥24 chars), `NODE_ENV=production`, `CORS_ORIGINS=https://<demo-domain>` |
| Sync guard | `DB_SYNC_ALTER` is ignored in production by design; the demo DB schema is created once from the migration/schema step during provisioning (never via dev auto-sync against shared infra) |
| Dev DB untouched | The local development database keeps its real data (4 clients / 8 providers / 9 requests / 4 admins incl. the production admin account); **no demo accounts or demo rows are ever created there** |
| Fail-closed | Demo API configured with only demo credentials — even if the API is fully compromised, its DB user has no access to any other schema |

---

## 9. Demo Account Provisioning Plan — 🟦 Prepared

Two accounts, existing only in the isolated demo DB:

| Account | Role | Email (reserved domain) |
|---|---|---|
| Demo Admin | `admin` | `demo.admin@example.com` |
| Demo User | `user` | `demo.user@example.com` |

**Provisioning (safe by construction):**

1. Passwords are **never** committed, never in frontend code, never in the seed source as plaintext. They are supplied at provisioning time via demo-server env vars (`DEMO_ADMIN_PASSWORD`, `DEMO_USER_PASSWORD`) or typed interactively during the one-time seed run over SSH.
2. The seed script calls the existing `hashPassword()` (bcrypt) after validating with the existing `validatePassword()` policy — the exact policy of the app (8–72 chars, upper+lower+digit+special, no whitespace, not in the common-password blocklist, e.g. avoid `P@ssw0rd123`, `Aa123456!` — both are on the blocklist).
3. Rows are created via the existing `Admin` model (`email`, `passwordHash`, `role`) — no schema changes, no new tables, no model changes.
4. Modeled on the existing guarded dev seed (`src/seed/index.js`): idempotent, transactional, and **hard-gated to the demo environment** (runs only when pointed at the demo DB with an explicit `DEMO_SEED=true` flag; the existing `isProduction()` gate and dev gates remain untouched).
5. Never run against the development DB — the script aborts unless `DB_NAME === 'khedmahub_demo'`.

🟨 **Recommended (needs owner decision):** publish the demo credentials visibly on the demo login screen (or a small `/demo` landing page). For a portfolio demo this is intentional and standard practice — the accounts are fictional and resettable. The credentials would then be "public", but they only ever open the isolated demo environment, which is exactly the design. Alternative: keep credentials in the repo README only. **Decision needed from owner (§15).**

---

## 10. Fictional Demo Data Plan — 🟦 Prepared

A fictional, internally consistent Egyptian-flavored dataset, seeded only into `khedmahub_demo`:

**Data hygiene rules:**

- All emails use reserved domains (`example.com` / `*.example.com`).
- Phones use clearly fictional formats (e.g. `+20 100 000 00XX`, `+20 111 111 11XX` — reserved-looking placeholder ranges, not real subscriber numbers).
- Names are common fictional Egyptian-style names (e.g. أحمد سمير، فاطمة الشربيني، محمد عبد الرحمن، منى عاطف، كريم زكي، هالة مصطفى). No real persons' data; no records copied from the dev DB.
- Foreign keys consistent by construction: providers reference valid `craftCategoryId`; requests reference valid `clientId` + `providerId`; reviews reference completed requests.
- Dashboard statistics are computed from these rows — they will match by definition since stats read the same tables.

**Seed sketch (targets, tuned while implementing):**

| Entity | Count | Notes |
|---|---|---|
| Craft categories | 5 | existing slugs: كهربائي/سباك/نجار/نقاش/حداد with base prices |
| Service categories | 3 | مطاعم / صيدليات / سوبر ماركت |
| Clients | ~8 | fictional names, @example.com emails, addresses + coords in fictional-but-plausible Cairo/Giza areas |
| Providers | ~10 | spread across all 5 crafts; mixed `isActive`/`isBlocked`/`status` states (including one blocked provider so reviewers see moderation states) |
| Provider documents | ~6 | attached to providers with varied review states |
| Public services (catalog) | ~8 | across service categories |
| Service requests | ~15 | distributed across **all six statuses**: `pending`, `accepted`, `rejected`, `awaiting_client_confirmation`, `completed`, `cancelled` — with `price`, `priceOfferStatus`, and timestamps consistent with each status transition |
| Client/Provider reviews | ~10 | tied to completed requests; `ratingAvg`/`ratingCount` on providers consistent with the review rows |
| Dashboard accounts | 2 | Demo Admin + Demo User (§9) |
| Notifications | a few | for the demo user/admin to see |

Both roles get meaningful data to explore: the Demo User sees the full business dataset; the Demo Admin additionally manages dashboard accounts.

---

## 11. Demo Reset Strategy — 🟦 Prepared (comparison) — 🟨 Recommended approach chosen

| Option | How it works | Pros | Cons |
|---|---|---|---|
| **A. Scheduled reseed** | Cron job (e.g. nightly 03:00) runs the seed script which truncates demo tables and re-inserts the fictional dataset | Simple, deterministic, self-healing | Truncate+reseed must be transactional and demo-DB-only |
| **B. Snapshot/restore (mysqldump)** | After seeding, take `mysqldump khedmahub_demo > baseline.sql`; reset = restore the dump (`mysql < baseline.sql`) | Restores *exactly* the pristine baseline incl. auto-increment positions; one command | Dump must be refreshed after any seed change |
| **C. Admin-only reset endpoint** | Authenticated admin-only API route (admin role), gated by a `DEMO_MODE=true` env flag, rate-limited | Resettable from the UI without SSH | Most code; a destructive endpoint exists even if protected — highest review/security burden |
| **D. Recreate from scratch** | Drop + recreate + reseed schema nightly | Absolute cleanliness | Slower; needs schema-creation automation (migrations) |

**🟨 Recommendation: Option B (baseline mysqldump restore), triggered by a cron job, with manual SSH re-run available.** It is the simplest safe approach: the destructive operation is a *server-side script owned by the operator*, not a public or authenticated endpoint; restoring a dump is atomic-enough for a demo and returns the dataset byte-for-byte to the pristine seeded state. Option A is a fine equivalent if the seed script is fully transactional. **No public reset endpoint is implemented in the first demo release** (Option C remains possible later, admin-only + `DEMO_MODE`-gated + rate-limited, pending owner approval).

**Nothing destructive is implemented now** — this section is design only.

---

## 12. Forgot Password / Email Recommendation — 🟦 Prepared — 🟨 Recommended

**Current state (verified):** Resend email delivery is **not** implemented. Recovery is identifier=EMAIL (`admins.email`); OTP is issued into an in-memory store (`src/utils/otp_store.js`) and, because no provider is configured, the OTP is disclosed **only** when `NODE_ENV !== 'production'`; production recovery is **BLOCKED** by design. The integration point for a future provider is the `issueOtp(...)` call site in `forgotPassword` (`src/apps/dashboard/controllers/auth.controller.js`), documented in `.env.example`.

**🟨 Recommendation for the demo: leave password recovery disabled, explicitly and honestly.**

- The demo DB contains only fictional accounts with `@example.com` addresses — real email delivery would be pointless anyway (nothing can receive mail at reserved domains).
- Running the demo with `NODE_ENV=production` means the OTP is never disclosed and recovery fails closed — the safe default, zero config, zero cost.
- **Required UX addition (small, prepared):** on the login screen, show a short demo notice: *"Password recovery is disabled in this demo — use the demo credentials provided."* This prevents recruiters from thinking recovery is broken rather than intentionally disabled.
- **Do not** integrate Resend or any SMTP for the demo: it adds a third-party dependency, cost, and a real secret to manage, for zero demo value. If a real (non-demo) deployment later wants recovery, the documented Resend path in `.env.example` is ready (free tier; needs a verified domain → domain purchase → owner approval, blocked for now).
- No pretending email works: no fake "email sent" success UX for real flows.

---

## 13. Hosting Comparison and Estimated Recurring Costs — 🟦 Prepared (no purchases made)

> **Update (2026-11-14):** the owner's target hosting cost is now **$0/month**, so the actively evaluated direction is a **free-tier stack: Cloudflare Pages (frontend) + Render Free (API) + TiDB Cloud Starter (MySQL-compatible DB)** — feasibility-audited with three small required changes (SPA `_redirects`, build-time absolute API URL, DB TLS support in `db.js`) and one trade-off decision (Render free-tier cold starts). Details in `DEPLOYMENT-PLAN.md` §1a and the Phase 5+ deployment-readiness audit notes. **Nothing is deployed.** The VPS comparison below is preserved as the historical fallback analysis; its "RECOMMENDED" label reflects the original assessment date only.

Assumptions: tiny traffic (recruiters, not users), one small API process, one small MySQL DB, one static SPA. No enterprise infrastructure needed.

| Option | Composition | Est. monthly cost | Pros | Cons |
|---|---|---|---|---|
| **1. Single small VPS** 🟨 **RECOMMENDED** | 1 vCPU/2–4 GB VPS (Hetzner CX22 ≈ €4, DigitalOcean $6, Linode $5) running nginx + Node API + MariaDB + demo DB; Let's Encrypt TLS; nightly snapshot or mysqldump | **~$4–6/mo** | Cheapest reliable always-on option; full control; one machine to manage; snapshots = backup; matches existing `DEPLOYMENT-PLAN.md` direction | You administer the box (patching, firewall) — manageable, ~1 hr/month |
| 2. PaaS (Render / Railway / Fly.io) | API service + managed MySQL + static SPA | **~$7–15/mo** (DB is the expensive part; often $5–7 alone) | Least ops; automatic TLS | MySQL on PaaS costs more; free tiers unreliable/expire; less control |
| 3. Free tiers (Oracle Always Free VM, Fly allowances) | Small free VM/instance | **$0** | Zero cost | Reliability and availability caveats; recruiter-facing demo should not die; more setup friction |
| 4. Local PC + Cloudflare Tunnel | Home machine + tunnel | **$0** | Free | Not always-on, machine noise/uptime issues — not suitable for a public recruiter demo |

**🟨 Recommended: Option 1 — one small VPS, ~$4–6/month total, all-in.** Backups: nightly `mysqldump` of the demo DB (tiny — a few hundred KB) kept on the VPS + optional weekly copy to free object storage; VPS snapshot (~20% of instance cost, ~$1) optional. The demo DB is disposable by design (full restore = reseed, §11), so backup requirements are minimal — this is a portfolio demo, not production.

**Deployment stack on the VPS (prepared design):** nginx (TLS via Let's Encrypt, security headers: HSTS, X-Content-Type-Options, X-Frame-Options DENY, Referrer-Policy) → static `dist/khedmahub-dashboard` + reverse proxy `/api` → Node (systemd service, restart-on-failure) → MariaDB (localhost-only). Health checks: `/api/health` (existing) monitored by a simple uptime checker (free: UptimeRobot). Secrets: demo `.env` on server only, `chmod 600`, never committed; fresh `JWT_SECRET_DASHBOARD` generated at provisioning.

---

## 14. Deployment Blockers — 🟥 All pending owner approval/action

1. **Owner approval to commit** the Phase 5 dependency/lockfile changes + this report (no commits allowed this phase — 4 modified files remain uncommitted).
2. **PR/merge decision:** the branch `chore/khedmahub-dashboard-review` is on the remote; GitHub offers a PR. Merging into `main` requires owner approval.
3. **VPS purchase/account creation** (external service, money) — blocked.
4. **Domain / DNS:** TLS needs a real domain (Let's Encrypt). Options: buy a cheap domain (~$10/yr) or use an `sslip.io`/`nip.io` wildcard-DNS domain (free, works with Let's Encrypt, less "professional" for a portfolio). **Decision needed.**
5. **Schema provisioning path:** the backend currently has an empty migrations directory (schema created via dev `DB_SYNC_ALTER` auto-sync). For the demo VPS, schema must be created once by a controlled provisioning step on the empty demo DB. A proper migrations baseline is the cleaner long-term fix (flagged in prior phases; `tokenVersion` migration also remains unexecuted). Decision needed on doing the migration baseline before or during demo deployment.
6. **Demo credential display policy** (§9) — decision needed.
7. **Resend/email decision** (§12) — decision needed (recommendation: stay disabled for demo).
8. **Reset mechanism implementation** (§11) — blocked until architecture review sign-off.

## 15. Decisions That Require Owner Approval

| # | Decision | Recommendation |
|---|---|---|
| 1 | Commit + push the dependency updates (1 new commit on the same branch) | **Yes** — verified safe: 51/51 backend tests, 8/8 dashboard tests, green builds, audit improvements |
| 2 | Merge the branch PR into `main` | Yes, after review — CI test workflow (committed in `d0767fb`) becomes active on PR |
| 3 | Approve hosting purchase: small VPS (~$4–6/mo) | Recommended Option 1 (§13) |
| 4 | Approve domain purchase (~$10/yr) vs free sslip.io subdomain | Real domain recommended for a portfolio-facing demo |
| 5 | Approve demo credential visibility (login screen + README) | Recommended: visible — fictional, isolated, resettable accounts |
| 6 | Approve "recovery disabled" demo notice | Recommended (§12) |
| 7 | Approve reset approach (baseline-dump restore via cron) | Recommended (§11) |
| 8 | Approve migration baseline work (schema + `tokenVersion`) before public demo | Recommended before any public exposure |
| 9 | Keep npm at 11.6.2 globally (or revert to 10.9.3) | Keep — required for Angular peer resolution; reversible |

## 16. Exact Next Recommended Phase

> **Update (2026-11-14):** hosting direction evolved to the $0 free-tier stack under evaluation (see §13 note and `DEPLOYMENT-PLAN.md` §1a); step 6's VPS provisioning would be replaced by the free-stack provisioning steps once the owner approves that direction.

**Phase 6 — Demo Provisioning Implementation (local, no deployment):**

1. Commit the Phase 5 dependency changes (pending owner approval — Decision #1).
2. Implement the demo seed script (guarded, demo-DB-only): demo accounts + fictional dataset per §9–§10, with FK-consistency and stats-consistency checks inside the script.
3. Implement the reset tooling: baseline `mysqldump` + restore script + cron example (server-side files, not executed locally).
4. Add the login-screen demo-credentials hint + "recovery disabled" notice (frontend, reading from config, no plaintext secrets beyond the intentional demo hint).
5. Prepare the deployment pack (docs + scripts only): `nginx` site config, systemd unit, demo `.env.example`, provisioning checklist.
6. On approval of §15 #3–#5: provision VPS → create demo DB + least-privilege user → deploy API + static dashboard → seed → verify end-to-end with both demo roles → set up reset cron + backups.
7. Final verification pass: fresh audits, backend tests, dashboard tests/build, manual two-role walk-through against the deployed demo.

---

## Appendix A — Evidence Summary

| Item | Evidence |
|---|---|
| Remote branch at `d0767fb` | `git ls-remote` output (§1) |
| Backend before/after audit counts | `npm audit --json` metadata (§2.1, §4) |
| Sequelize uses only `uuid.v1/v4` | grep of `node_modules/sequelize/lib` (§6.1) |
| `ALLOWED_CAST_TYPES` whitelist live in 6.37.8 | grep of `query-generator.js` (§3.1) |
| Backend tests 51/51 | `npm test` output (§5) |
| Dashboard tests 8/8, build green | `npm test` / `npm run build` output (§5) |
| Lockfile backup | local temp backup file (path redacted for publication) |
| Dashboard version drift check | programmatic diff of backup vs current lockfile (§3.2) |
| Password policy constraints | `src/utils/passwordPolicy.js` (§9) |
| Seed guard pattern | `src/seed/index.js` (`isProduction()` gate) (§9) |
| Recovery/OTP state | `.env.example` + `src/utils/otp_store.js` (§12) |
| Demo data model grounding | `src/models/` (Provider, ServiceRequest statuses ENUM incl. `awaiting_client_confirmation`, CraftCategory, ServiceCategory, Client, ProviderDocument, PublicService, reviews) (§10) |

---

## Appendix B — Post-Phase 5 Addendum (2026-11-14)

- **Developer signature added to the dashboard sidebar** — ✅ Implemented & Verified: "Developed by Seif Osama" pinned below the user block in `app-sidebar` (template + reusable `developerCredit` `@Input()` + subtle SCSS using existing rail tokens + small-screen tweak). Verified: dashboard tests 8/8, production build exit 0, compiled `.sidebar-signature` styles confirmed in the production bundle. Changes are uncommitted (pending owner approval alongside the Phase 5 dependency changes).
- **Documentation reorganized** into `docs/` (architecture / database / deployment / security / testing / reports); this report moved from the repository root to `docs/security/`.
- **$0 free-tier hosting direction** (Cloudflare Pages + Render Free + TiDB Cloud Starter) is under evaluation per the owner's updated cost target — see §13 note.
