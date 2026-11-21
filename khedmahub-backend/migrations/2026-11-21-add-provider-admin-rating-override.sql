-- ============================================================================
-- Migration: add providers.adminRatingOverride
-- Status: ACTIVE (applied by scripts/migrate.cjs)
-- Purpose:
--   Store an explicit admin-managed display rating for a provider. Genuine
--   review aggregates remain authoritative; this value is shown separately
--   and used only as a fallback when no reviews exist. No
--   provider_reviews/client_reviews rows are created, changed, or deleted.
--
-- Safety:
--   - Additive and nullable; existing rows keep their current rating display.
--   - Guarded so a partially-applied migration can be re-run safely.
--   - DECIMAL(3,2) stores 0.00-9.99; the API enforces 0-5 in half-star steps.
-- ============================================================================

SET @kh_provider_override_exists = (
  SELECT COUNT(*)
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'providers'
    AND COLUMN_NAME = 'adminRatingOverride'
);

SET @kh_provider_override_sql = IF(
  @kh_provider_override_exists = 0,
  'ALTER TABLE `providers` ADD COLUMN `adminRatingOverride` DECIMAL(3,2) NULL AFTER `ratingCount`',
  'SELECT 1'
);

PREPARE kh_provider_override_stmt FROM @kh_provider_override_sql;
EXECUTE kh_provider_override_stmt;
DEALLOCATE PREPARE kh_provider_override_stmt;
