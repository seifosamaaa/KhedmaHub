# KhedmaHub — Database Migration Runbook

**Status of both migrations: PREPARED → REVIEWED (in depth: [`MIGRATION-REVIEW.md`](MIGRATION-REVIEW.md); re-verified against the live schema 2026-11-13). NOT approved, NOT executed, NOT verified. This runbook is the operational procedure to execute ONLY after explicit owner approval.**

| Migration | Purpose | Status |
|---|---|---|
| `2026-11-12-add-token-version.sql` | Adds `admins.tokenVersion INT NOT NULL DEFAULT 0` → enables immediate session revocation after password changes | Prepared • Reviewed • **Not approved / not executed** |
| `2026-11-11-fk-delete-policy.sql` | Rebuilds 7 FK constraints from `ON DELETE CASCADE` → `RESTRICT` so business history (requests, reviews) can never be silently destroyed | Prepared • Reviewed • **Not approved / not executed** |

Recommended order: **token-version first, FK policy second** (unchanged from the review — smallest and safest first; each is independently rollback-able).

---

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
2. Backend suite `npm test` → expect **51/51**.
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
