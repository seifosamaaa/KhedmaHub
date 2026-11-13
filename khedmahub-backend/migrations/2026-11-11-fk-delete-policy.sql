-- ============================================================================
-- Migration: FK delete-policy hardening
-- Status: PREPARED — NOT EXECUTED. Requires owner approval before running.
-- Generated: 2026-11-11 (Dashboard-only scope)
--
-- WHY
-- Every foreign key in the schema was created with ON DELETE CASCADE.
-- Verified impact (live test): deleting one client silently destroyed their
-- service_requests (order history). Deleting a craft category would also
-- delete all providers in it (currently guarded only at application level).
--
-- WHAT CHANGES
-- 1) service_requests.clientId / providerId : CASCADE -> RESTRICT
--    Order history is business data; it must never vanish silently when a
--    client/provider record is deleted.
-- 2) provider_reviews.clientId/providerId, client_reviews.clientId/providerId
--    : CASCADE -> RESTRICT. Reviews are historical records.
-- 3) providers.craftCategoryId : CASCADE -> RESTRICT (defense-in-depth; the
--    application already refuses to delete a craft category with providers).
--
-- UNCHANGED (CASCADE is correct for these)
-- - client_addresses.clientId      (personal data, no business history)
-- - client_favorites.clientId      (transient personal data)
-- - provider_documents.providerId  (no orphan PII after provider removal)
-- - *_reviews.requestId            (reviews are attachments to a request)
-- - public_services.categoryId     (guarded in the application; category
--                                   delete is admin-only and intentional)
--
-- NOTES
-- - No data is modified. No tables/columns are dropped.
-- - Idempotency: re-running fails only if the names below no longer exist.
-- - Run with the app stopped (or in a maintenance window).
-- ============================================================================

-- 1) service_requests -------------------------------------------------------
ALTER TABLE `service_requests`
  DROP FOREIGN KEY `service_requests_ibfk_37`,
  ADD CONSTRAINT `service_requests_ibfk_37` FOREIGN KEY (`clientId`)
    REFERENCES `clients` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `service_requests`
  DROP FOREIGN KEY `service_requests_ibfk_38`,
  ADD CONSTRAINT `service_requests_ibfk_38` FOREIGN KEY (`providerId`)
    REFERENCES `providers` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- 2) provider_reviews -------------------------------------------------------
ALTER TABLE `provider_reviews`
  DROP FOREIGN KEY `provider_reviews_ibfk_22`,
  ADD CONSTRAINT `provider_reviews_ibfk_22` FOREIGN KEY (`providerId`)
    REFERENCES `providers` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `provider_reviews`
  DROP FOREIGN KEY `provider_reviews_ibfk_23`,
  ADD CONSTRAINT `provider_reviews_ibfk_23` FOREIGN KEY (`clientId`)
    REFERENCES `clients` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- 3) client_reviews ---------------------------------------------------------
ALTER TABLE `client_reviews`
  DROP FOREIGN KEY `client_reviews_ibfk_22`,
  ADD CONSTRAINT `client_reviews_ibfk_22` FOREIGN KEY (`providerId`)
    REFERENCES `providers` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `client_reviews`
  DROP FOREIGN KEY `client_reviews_ibfk_23`,
  ADD CONSTRAINT `client_reviews_ibfk_23` FOREIGN KEY (`clientId`)
    REFERENCES `clients` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- 4) providers -> craft_categories (defense-in-depth) -----------------------
ALTER TABLE `providers`
  DROP FOREIGN KEY `providers_ibfk_1`,
  ADD CONSTRAINT `providers_ibfk_1` FOREIGN KEY (`craftCategoryId`)
    REFERENCES `craft_categories` (`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
