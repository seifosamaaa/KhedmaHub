-- ============================================================================
-- Migration: session revocation support (tokenVersion)
-- Status: PREPARED — NOT EXECUTED. Requires owner approval before running.
-- Generated: 2026-11-12 (Dashboard-only scope)
--
-- WHY
-- After a password change/reset, previously issued JWTs remained valid until
-- expiry (JWT_EXPIRES_IN, default 30d). This column enables immediate
-- revocation: the version is embedded in every dashboard JWT (`tv` claim) and
-- compared on every authenticated request.
--
-- IMPACT
-- - Additive only: adds one nullable column. No data is changed or dropped.
-- - Idempotency-safe to run once; re-running fails only if already applied.
-- - The backend already contains the supporting logic and activates revocation
--   automatically the moment this column exists (no code change needed).
-- - One-time effect after running: users are NOT logged out immediately; each
--   account's version starts at 0, matching the `tv` in currently issued
--   tokens. Revocation takes effect on the next password change.
-- ============================================================================

ALTER TABLE `admins`
  ADD COLUMN `tokenVersion` INT NOT NULL DEFAULT 0;
