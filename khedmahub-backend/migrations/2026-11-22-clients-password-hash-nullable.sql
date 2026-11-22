-- ============================================================================
-- Migration: make clients.passwordHash nullable
-- Status: ACTIVE (manual, local database; not part of the approval-gated runner)
-- Purpose:
--   Clients have no login/session flow in the current product. The legacy
--   `passwordHash` column is retained only for schema compatibility. NULL is
--   the explicit representation of "no credential stored"; it can never
--   authenticate because no code path compares a Client password hash.
--
-- Safety:
--   - Changes only the nullability of `clients.passwordHash`.
--   - Does NOT rewrite, backfill, or delete any existing Client row.
--   - Does NOT touch authentication identifiers, emails, phones, or reviews.
--   - Guarded so a partially-applied migration can be re-run safely.
-- ============================================================================

SET @kh_client_hash_nullable = (
  SELECT IS_NULLABLE
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'clients'
    AND COLUMN_NAME = 'passwordHash'
);

SET @kh_client_hash_sql = IF(
  @kh_client_hash_nullable = 'NO',
  'ALTER TABLE `clients` MODIFY COLUMN `passwordHash` varchar(255) NULL',
  'SELECT 1'
);

PREPARE kh_client_hash_stmt FROM @kh_client_hash_sql;
EXECUTE kh_client_hash_stmt;
DEALLOCATE PREPARE kh_client_hash_stmt;
