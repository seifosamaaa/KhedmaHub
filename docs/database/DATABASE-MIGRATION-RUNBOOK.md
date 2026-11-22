# KhedmaHub — Database Migration Runbook

## Migration overview

| Migration | Purpose | Status |
|---|---|---|
| `2026-11-21-add-service-request-order-number.sql` | Adds `service_requests.orderNumber VARCHAR(32)`, backfills deterministic `KH-` references from the immutable `id`, and creates the single unique index `service_requests_order_number_unique` | **Verified on disposable databases (MariaDB 10.4 / MySQL 8 compatible)** • applied via `npm run db:migrate` • **applied to `dakrory_backend` after a verified full backup** |
| `2026-11-21-add-provider-admin-rating-override.sql` | Adds nullable `providers.adminRatingOverride DECIMAL(3,2)` for a clearly labeled no-reviews admin fallback; genuine review aggregates stay authoritative | **Verified on disposable databases** • applied via `npm run db:migrate` • **applied to `dakrory_backend` after a verified full backup** |
| `2026-11-22-clients-password-hash-nullable.sql` | Makes legacy `clients.passwordHash` nullable so passwordless Client creation can store an explicit `NULL` ("no credential"); no row data is rewritten | **Verified on a disposable database** • **applied manually to `dakrory_backend` after a verified full backup** • intentionally **not** in `ACTIVE_MIGRATIONS` because it changes nullability of an existing column |
| `2026-11-12-add-token-version.sql` | Adds `admins.tokenVersion INT NOT NULL DEFAULT 0` → enables immediate session revocation after password changes | Prepared • Reviewed (in depth: [`MIGRATION-REVIEW.md`](MIGRATION-REVIEW.md)) • **Not approved / not executed** |
| `2026-11-11-fk-delete-policy.sql` | Rebuilds 7 FK constraints from `ON DELETE CASCADE` → `RESTRICT` so business history (requests, reviews) can never be silently destroyed | Prepared • Reviewed • **Not approved / not executed** |

The two 2026-11-21 migrations are **active**: they are applied through the
tracked runner (`npm run db:migrate`) and are required by the Orders and
review-first rating features. The 2026-11-22 nullability change is applied
manually after review; fresh databases get the nullable column from the Sequelize
model, so CI needs no extra step. The two older migrations remain approval-gated
and are intentionally **not** auto-applied by the runner. Sections 1–8 below are
the original procedures for those two approval-gated migrations.

---

## A. orderNumber migration (Orders feature)

### Why it exists

The Orders CRUD feature added a backend-generated, immutable business reference
(`KH-000123`) derived from `service_requests.id`. Before the approved migration,
the developer database `dakrory_backend` had the old schema (verified read-only
2026-11-21: 98 order rows, **no** `orderNumber` column, **no** order-number
index), which made Sequelize's `sync()` fail with
`ER_KEY_COLUMN_DOES_NOT_EXIST: Key column 'orderNumber' doesn't exist in table`.
After a verified backup and owner approval, `npm run db:migrate` applied the
active migrations to `dakrory_backend`; all 98 order rows were preserved and
`provider_reviews` remained empty.

### What the migration does (in order)

1. Adds `orderNumber VARCHAR(32) NULL AFTER id` **only if missing**.
2. Backfills every NULL/empty value with
   `CONCAT('KH-', LPAD(CAST(id AS CHAR), GREATEST(6, CHAR_LENGTH(CAST(id AS CHAR))), '0'))`
   — at least six digits, **no truncation** for ids longer than six digits, and
   already-valid non-empty values are preserved.
3. Aborts with a clear error if duplicate `orderNumber` values exist.
4. Drops the two legacy duplicate index names (`service_requests_order_number`,
   `service_requests_orderNumber_unique`) if present.
5. Creates exactly one unique index named `service_requests_order_number_unique`.

All DDL guards use `information_schema` + `PREPARE`/`EXECUTE`, which works on
both MariaDB 10.4 and MySQL 8.0 (no `IF NOT EXISTS`, no stored procedures).
Every step is guarded, so a partially applied migration is safe to re-run.
Tracking lives in `schema_migrations`; the runner records a migration only after
it succeeds. Legacy approval-gated migrations are never auto-applied.

### Backup (mandatory for an existing database)

DDL in MySQL/MariaDB auto-commits, so take and verify a full backup first:

```bash
mysqldump -u <admin> -p --single-transaction --routines --triggers --events \
  dakrory_backend > /backups/dakrory_pre_order_number_$(date +%F_%H%M).sql
ls -lh /backups/dakrory_pre_order_number_*.sql
```

### Exact safe commands (run only after owner approval)

```bash
# 1. Stop the backend dev server so there are no concurrent writes.

# 2. Apply the migration from khedmahub-backend/
cd khedmahub-backend
npm run db:migrate
```

Fresh databases (local or GitHub Actions CI) need no manual SQL: `db:migrate`
detects an empty database, creates all tables from the Sequelize models
(create-only, **no** `sync({ alter })`), then applies the migration. CI runs
`npm run db:migrate` before starting the server; the server then runs a read-only
preflight and fails with an actionable message if the schema is not ready.

### Verification (read-only)

```sql
SHOW COLUMNS FROM service_requests LIKE 'orderNumber';
SHOW INDEX FROM service_requests WHERE Key_name = 'service_requests_order_number_unique';
SELECT COUNT(*) AS total,
       SUM(`orderNumber` IS NULL OR `orderNumber` = '') AS missing
FROM service_requests;
SELECT `orderNumber`, COUNT(*) AS c
FROM service_requests
GROUP BY `orderNumber` HAVING c > 1;
```

Expected: column present (`varchar(32)`, `YES` nullability); exactly one unique
index with the exact name above; `missing = 0`; zero duplicate rows.

### Recovery if a migration fails partway through

- Because every step is guarded and tracking is written only on success, fix the
  cause and re-run `npm run db:migrate` — it resumes safely without duplicating
  the column or index.
- If the failure is "duplicate orderNumber values": resolve or clear the
  duplicated values, then re-run.
- Last resort: restore the pre-migration dump
  (`mysql -u <admin> -p dakrory_backend < /backups/dakrory_pre_order_number_*.sql`).

---

## B. Legacy approval-gated migrations (original procedure)

## 1. Preconditions (all must be true before step 2)

- [ ] Owner approval recorded for both migrations.
- [ ] Execution host has `mysql` client access and the migration files.
- [ ] Application stopped or in a declared maintenance window (FK migration requires no concurrent writes).
- [ ] Sufficient disk for a full dump.
- [ ] Dev/staging rehearsal completed (run both scripts against a restored copy of the backup first — strongly recommended).
- [ ] DB server is MariaDB 10.4 / MySQL 8-compatible (dev DB verified: MariaDB 10.4.32).

## 2. Pre-migration backup

```bash
mysqldump -u <admin> -p --single-transaction --routines --triggers --events \
  dakrory_backend > /backups/dakrory_pre_migration_$(date +%F_%H%M).sql
```

Integrity verification (mandatory — a backup you haven't verified is not a backup):

```bash
# size sanity
ls -lh /backups/dakrory_pre_migration_*.sql
# restore into a scratch database
mysql -u <admin> -p -e "CREATE DATABASE dakrory_verify CHARACTER SET utf8mb4"
mysql -u <admin> -p dakrory_verify < /backups/dakrory_pre_migration_*.sql
# row-count spot check vs production
mysql -u <admin> -p -e "SELECT (SELECT COUNT(*) FROM dakrory_backend.clients) a,(SELECT COUNT(*) FROM dakrory_verify.clients) b, (SELECT COUNT(*) FROM dakrory_backend.providers) c,(SELECT COUNT(*) FROM dakrory_verify.providers) d, (SELECT COUNT(*) FROM dakrory_backend.service_requests) e,(SELECT COUNT(*) FROM dakrory_verify.service_requests) f, (SELECT COUNT(*) FROM dakrory_backend.admins) g,(SELECT COUNT(*) FROM dakrory_verify.admins) h"
# expect matching pairs; then drop the scratch DB
mysql -u <admin> -p -e "DROP DATABASE dakrory_verify"
```

## 3. State snapshot (for rollback comparison)

```sql
SELECT TABLE_NAME, CONSTRAINT_NAME, DELETE_RULE
FROM information_schema.REFERENTIAL_CONSTRAINTS
WHERE CONSTRAINT_SCHEMA = 'dakrory_backend'
  AND CONSTRAINT_NAME IN ('service_requests_ibfk_37','service_requests_ibfk_38',
    'provider_reviews_ibfk_22','provider_reviews_ibfk_23',
    'client_reviews_ibfk_22','client_reviews_ibfk_23','providers_ibfk_1');
-- Verified 2026-11-13: 7 rows, all DELETE_RULE = CASCADE

SHOW COLUMNS FROM admins LIKE 'tokenVersion';  -- expected: empty (absent)
```

## 4. Execution

### Step 1 — token-version

```bash
# from the repository root
mysql -u <admin> -p dakrory_backend < khedmahub-backend/migrations/2026-11-12-add-token-version.sql
```

Expected runtime: sub-second (4 admin rows). Safe to run with the app up, but a restart right after is cleanest.

### Step 2 — FK delete policy (maintenance window)

```bash
# from the repository root
mysql -u <admin> -p dakrory_backend < khedmahub-backend/migrations/2026-11-11-fk-delete-policy.sql
```

Expected runtime: seconds (7 small-table ALTERs). Each takes a metadata lock — the app must be stopped or idle.

## 5. Post-migration schema checks

```sql
SHOW COLUMNS FROM admins LIKE 'tokenVersion';  -- 1 row: int, NOT NULL, DEFAULT 0

SELECT TABLE_NAME, CONSTRAINT_NAME, DELETE_RULE
FROM information_schema.REFERENTIAL_CONSTRAINTS
WHERE CONSTRAINT_SCHEMA = 'dakrory_backend'
  AND CONSTRAINT_NAME IN ('service_requests_ibfk_37','service_requests_ibfk_38',
    'provider_reviews_ibfk_22','provider_reviews_ibfk_23',
    'client_reviews_ibfk_22','client_reviews_ibfk_23','providers_ibfk_1');
-- expect: 7 rows, all DELETE_RULE = RESTRICT
```

## 6. Application smoke tests (after restart)

1. `GET /health` → `{"ok":true,"db":"up"}`.
2. Backend suite `npm test` → all green (now includes the isolated order-number migration tests).
3. Admin login → 200; all business pages load.
4. Session revocation (only meaningful after Step 1): log in as admin → note token; change that user's password via Users Management; replay the old token on `GET /auth/me` → expect **401**; login with the new password → 200.
5. Delete-guard check: attempt to delete a client with existing requests → expect **409** (was previously possible via app guard only; now also enforced at DB level).
6. Delete a record **without** dependents → expect 200 (proves RESTRICT didn't over-block).

## 7. Abort / rollback criteria

- Any ALTER erroring mid-script → stop, inspect the verify query to see which constraints are already rebuilt, fix the cause, resume from the failed statement (DDL is not transactional; completed statements are idempotent-by-name failures if re-run).
- Application failing post-migration → rollback order: FK policy first (symmetric: re-run ALTER pairs with `RESTRICT` → `CASCADE`, same constraint names), then `ALTER TABLE admins DROP COLUMN tokenVersion;` (the app auto-reverts to version-0 behavior — detection is dynamic).
- Full restore path: `mysql dakrory_backend < /backups/dakrory_pre_migration_*.sql` (last resort; data-loss risk none from the migrations themselves — they contain no DELETE/UPDATE/DROP of data).

## 8. Post-migration monitoring (first 24 h)

- Watch API logs for `SequelizeForeignKeyConstraintError` (mapped to 409 — an increase means a delete flow is hitting the new DB-level guards; expected only for dependent records).
- Watch for unexpected 401 spikes (revocation active — should only affect sessions older than a password change).
- Confirm nightly backup job picks up the migrated DB.
