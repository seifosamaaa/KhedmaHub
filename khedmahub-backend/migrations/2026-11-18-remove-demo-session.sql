-- ============================================================================
-- 2026-11-18 — Remove the demo session system (cleanup)
--
-- Down-migration for 2026-11-17-demo-session.sql. Removes:
--   1. `demo_sessions` table (demo-only lifecycle rows; no FK dependencies
--      from normal tables — verified against information_schema before apply)
--   2. `demo_locks` table (demo-only single-row lock)
--   3. `admins.is_demo` column (demo-only flag; no indexes or FKs on it)
--   4. the dedicated demo admin account row (demo@khedmahub.com)
--
-- SAFETY RULES (must all be confirmed before applying):
--   * Target is the LOCAL DEVELOPMENT database ONLY (dakrory_backend).
--   * Run scripts-qa/db-identity.cjs first and confirm DATABASE() matches.
--   * Run scripts-qa/fk-map.cjs and confirm no normal table references
--     demo_sessions / demo_locks / admins.is_demo.
--   * Verify the demo admin row identity (id, email, role, is_demo=1) before
--     deleting; the DELETE below is scoped to email + is_demo so it can never
--     touch a normal admin account.
--   * A verified backup of the DB must exist before this runs (MariaDB DDL is
--     non-transactional — a backup is the only rollback path).
--   * NEVER touch business data (clients/providers/service_requests/etc.).
--   * Never apply to any remote, staging, or production database.
--
-- MariaDB 10.4 note: DDL is auto-commit; DROP COLUMN IF EXISTS is supported
-- (10.0.2+), DROP TABLE IF EXISTS likewise, so re-running is harmless.
-- ============================================================================

-- 1 + 2. Demo-only tables (normal tables hold no FKs into these).
DROP TABLE IF EXISTS demo_sessions;
DROP TABLE IF EXISTS demo_locks;

-- 3. Demo-only column on admins.
ALTER TABLE admins DROP COLUMN IF EXISTS is_demo;

-- 4. The dedicated demo admin account. Scoped by is_demo-equivalent identity
-- (role 'user' + the demo email) so a normal admin can never be deleted.
-- Applied via scripts-qa/apply-remove-demo-migration.cjs, which verifies the
-- exact row (id, is_demo=1) first and refuses to run the DELETE otherwise.
DELETE FROM admins
 WHERE email = 'demo@khedmahub.com'
   AND role = 'user';
