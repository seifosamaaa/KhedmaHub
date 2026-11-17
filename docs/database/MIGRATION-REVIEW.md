# Migration Review — KhedmaHub (PREPARED, NOT EXECUTED)

**Status: review only. Both migrations are awaiting explicit owner approval. Neither has been executed, and no schema or data was modified during this audit.**

Note: the token-version migration's actual filename is `2026-11-12-add-token-version.sql` (referred to elsewhere as `2026-11-12-token-version.sql`).

---

## Migration 1 — `2026-11-11-fk-delete-policy.sql` (FK delete-policy hardening)

### What it changes (7 constraint rebuilds, verified against the live DB on 2026-11-13)

Every named constraint was re-verified against `information_schema` this phase — all 7 names and current `ON DELETE CASCADE` rules match the live database exactly:

| # | Constraint | Column → Referenced table | Today | After |
|---|---|---|---|---|
| 1 | `service_requests_ibfk_37` | `service_requests.clientId` → `clients` | CASCADE | RESTRICT |
| 2 | `service_requests_ibfk_38` | `service_requests.providerId` → `providers` | CASCADE | RESTRICT |
| 3 | `provider_reviews_ibfk_22` | `provider_reviews.providerId` → `providers` | CASCADE | RESTRICT |
| 4 | `provider_reviews_ibfk_23` | `provider_reviews.clientId` → `clients` | CASCADE | RESTRICT |
| 5 | `client_reviews_ibfk_22` | `client_reviews.providerId` → `providers` | CASCADE | RESTRICT |
| 6 | `client_reviews_ibfk_23` | `client_reviews.clientId` → `clients` | CASCADE | RESTRICT |
| 7 | `providers_ibfk_1` | `providers.craftCategoryId` → `craft_categories` | CASCADE | RESTRICT |

Unchanged (CASCADE is correct): `client_addresses.clientId`, `client_favorites.clientId`, `provider_documents.providerId`, `provider_reviews.requestId` / `client_reviews.requestId` (reviews attach to a request), `public_services.categoryId` (app-guarded, admin-only).

### Safety analysis

- **Historical-record protection (the core goal):** after execution, deleting a client or provider that has service requests or reviews is impossible at the DB level. Verified live test from the earlier phase: today, deleting one client silently destroyed their `service_requests` (order history). The migration eliminates that class of data loss permanently.
- **Additive/destructive?** It is *metadata-only* — each statement is a `DROP FOREIGN KEY` + `ADD CONSTRAINT` pair on the same column. No data is modified, no tables/columns are dropped, no column type changes.
- **Orphaned records / failure risk:** RESTRICT constraints cannot fail on existing data (they only block future deletes). There is no data conversion. `ALTER TABLE` will succeed as long as the named constraints exist — names were re-verified 2026-11-13. If a constraint name ever differs (e.g. after a restore with renamed FKs), that single statement fails and the remaining statements are independent (no transaction wrapping) — check before/after with the query in "Verification" below.
- **Locking:** each `ALTER TABLE` on InnoDB takes a brief metadata lock. With the small tables involved this is seconds. Run with the app stopped or in a maintenance window.
- **Rollback:** full recovery is possible — re-run the same statements with `CASCADE` in place of `RESTRICT` (the file could be inverted statement-for-statement). No data loss is possible from either direction; rollback only restores the previous (dangerous) delete behavior.
- **Effect on existing records:** none at execution time. Behavior changes only for future `DELETE` attempts against referenced rows.
- **Effect on Dashboard flows:** deletes of clients/providers/categories *with dependents* now fail at the DB level. The application already pre-checks requests (and reviews, defense-in-depth) and returns a localized 409, so UX is unchanged. Deletes of unreferenced records work normally.

### Prerequisites & execution order

1. Stop the backend (or accept brief metadata locks).
2. Execute the file as-is; statement order within it doesn't matter.
3. This migration is independent of Migration 2 — either order works.

### Verification after execution

```sql
SELECT TABLE_NAME, CONSTRAINT_NAME, DELETE_RULE
FROM information_schema.REFERENTIAL_CONSTRAINTS
WHERE CONSTRAINT_SCHEMA = DATABASE()
  AND CONSTRAINT_NAME IN ('service_requests_ibfk_37','service_requests_ibfk_38',
    'provider_reviews_ibfk_22','provider_reviews_ibfk_23',
    'client_reviews_ibfk_22','client_reviews_ibfk_23','providers_ibfk_1');
-- expect DELETE_RULE = RESTRICT for all 7
```

Then a functional check: attempt to delete (in a test transaction) a client that has requests → expect an FK error; rollback.

---

## Migration 2 — `2026-11-12-add-token-version.sql` (session revocation)

### What it changes

One additive column:

```sql
ALTER TABLE `admins` ADD COLUMN `tokenVersion` INT NOT NULL DEFAULT 0;
```

### Safety analysis

- **Additive, non-destructive:** new nullable-default column; no existing column or row is touched. All existing admin rows get `tokenVersion = 0`.
- **Orphaned records / failure risk:** none — pure `ADD COLUMN`. The only failure mode is the column already existing (re-run), which errors harmlessly.
- **Locking:** trivial table rebuild on a small table (admins); sub-second.
- **Effect on existing records / sessions:** existing JWTs carry no `tv` claim or carry `tv: 0`. The middleware treats a missing `tv` as legacy-valid and compares `tv: 0` against stored `0` → **no one is logged out when the migration runs**. Revocation takes effect from the next password change/reset per account.
- **Application compatibility (verified in code this phase):**
  - `src/utils/tokenVersion.js` auto-detects the column via `information_schema` (cached) and behaves as version 0 until the column exists — the app runs correctly both before and after the migration with **no code change or restart needed at migration time** (the cache is checked per server process; a restart after migration is harmless either way).
  - Login embeds `tv: getTokenVersion(admin.id)`.
  - `requireDashboardAuth` (async) rejects tokens whose `tv` no longer matches → 401 "Session expired. Please sign in again." The Angular global interceptor catches the 401 and redirects to `/login` (verified previously in browser E2E).
  - **Bug fixed this phase:** `resetPassword` previously called `bumpTokenVersion(admin)` with a Sequelize *Model instance* instead of `admin.id` — the SQL parameter would have bound garbage and the version bump would silently fail (masked today because the column does not exist). Fixed to `bumpTokenVersion(admin.id)`; also moved the bump in `updateUser` to *after* a successful update so a failed update can't revoke sessions.
- **Rollback:** `ALTER TABLE admins DROP COLUMN tokenVersion;` — the app reverts to version-0 behavior automatically (detection is dynamic). No data loss (the counter itself is disposable; old tokens simply become valid again until expiry, which is the pre-migration status quo).
- **Failure behavior:** if the `information_schema` probe errors, the code degrades to "column missing" (revocation disabled) rather than locking all sessions out — fail-open, which is the correct default for auth availability.

### Prerequisites & execution order

1. Can run while the app is running (detection is dynamic), but a restart right after is the cleanest.
2. Independent of Migration 1 — any order.

### Verification after execution

```sql
SHOW COLUMNS FROM admins LIKE 'tokenVersion';   -- expect one row, INT, DEFAULT 0
```

Functional: log in → note token; change that user's password via `PUT /auth/users/:id` → replay the old token on `GET /auth/me` → expect **401**; log in with the new password → 200.

---

## Deployment order summary

1. (Owner approval) → 2. Backup DB → 3. Run FK migration (maintenance window) → 4. Run token-version migration → 5. Verify per the queries above → 6. Restart backend → 7. Run `npm test` (backend suite) as a smoke test.


---

## Execution plan (prepared 2026-11-13 — DO NOT RUN without explicit owner approval)

Re-verified live against the database on **2026-11-13**: all 7 constraint names in
`2026-11-11-fk-delete-policy.sql` match the live schema exactly (same names, same
columns, all currently `ON DELETE CASCADE`), and `admins.tokenVersion` does not
exist yet, so both migrations are still applicable exactly as written.

### Pre-flight (before touching anything)

1. **Backup:** `mysqldump -u root -p --single-transaction --routines --triggers dakrory_backend > dakrory_backup_<date>.sql` — verify the dump file is non-trivial and test-restore into a scratch database if time allows.
2. **Confirm no traffic:** announce a maintenance window; the backend may stay up (see per-step notes).
3. **Record current state** for rollback comparison:

```sql
SELECT TABLE_NAME, CONSTRAINT_NAME, DELETE_RULE FROM information_schema.REFERENTIAL_CONSTRAINTS
WHERE CONSTRAINT_SCHEMA = 'dakrory_backend'
  AND CONSTRAINT_NAME IN ('service_requests_ibfk_37','service_requests_ibfk_38',
    'provider_reviews_ibfk_22','provider_reviews_ibfk_23',
    'client_reviews_ibfk_22','client_reviews_ibfk_23','providers_ibfk_1');
-- expect: 7 rows, all DELETE_RULE = CASCADE (exactly what was verified 2026-11-13)
```

### Step 1 — `2026-11-12-add-token-version.sql` (run FIRST: smallest risk)

```bash
mysql -u root -p dakrory_backend < khedmahub-backend/migrations/2026-11-12-add-token-version.sql
```

- Runtime: sub-second (`admins` has 4 rows).
- Safe while the app is running (the column is auto-detected at runtime); restart the backend afterwards for cleanliness.
- **Verify:** `SHOW COLUMNS FROM admins LIKE 'tokenVersion';` → 1 row, INT, DEFAULT 0.
- **Smoke:** `GET /health` → `{"ok":true,"db":"up"}`; log in → 200; existing sessions keep working (no forced logout).

### Step 2 — `2026-11-11-fk-delete-policy.sql` (short maintenance window)

```bash
mysql -u root -p dakrory_backend < khedmahub-backend/migrations/2026-11-11-fk-delete-policy.sql
```

- **Run with the app stopped or idle:** each of the 7 ALTERs takes a metadata lock; concurrent writes would queue behind the locks.
- Runtime estimate: seconds (all four tables are small).
- **Verify:** re-run the pre-flight query — expect 7 rows, all `DELETE_RULE = RESTRICT`.
- **Functional check:** restart backend, run `npm test` (expect 51/51 — the suite proves the delete-guards via 409s).

### Abort / rollback

- **Step 1 rollback:** `ALTER TABLE admins DROP COLUMN tokenVersion;` — the app auto-reverts to version-0 behavior (dynamic detection).
- **Step 2 rollback:** re-run the same ALTER pairs with `RESTRICT` → `CASCADE` (same constraint names; symmetric).
- **Failure mid-script:** MySQL DDL is not transactional; if an ALTER fails, fix the cause and re-run from the failed statement (the verify query shows which are done).
- **Data-loss risk:** none in either migration — no DELETE/UPDATE/DROP of data anywhere.

### What still requires the owner

- [ ] Explicit approval to run Step 1 and Step 2 (order above).
- [ ] Confirmation of the maintenance window for Step 2.
- [ ] Backup taken and stored before any command runs.
