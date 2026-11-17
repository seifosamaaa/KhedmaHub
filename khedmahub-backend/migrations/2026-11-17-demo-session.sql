-- ============================================================================
-- 2026-11-17 — Portfolio Demo session foundation
--
-- Adds:
--   1. `demo_sessions`  — lifecycle records for public demo sessions
--   2. `demo_locks`     — single-row DB-backed claim/restore lock
--                         (correct across multiple backend instances and
--                         server restarts; NOT an in-process mutex)
--   3. `admins.is_demo` — marks the dedicated public demo account so the API
--                         can apply demo-only policy (session binding, no
--                         password recovery, per-login TTL) without touching
--                         the owner's private admin account.
--
-- Safe to re-run (idempotent), EXCEPT the final ALTER (admins.is_demo):
-- MariaDB/MySQL cannot express ADD COLUMN IF NOT EXISTS; guard that one
-- manually when re-applying (scripts-qa/apply-demo-migration.cjs does).
-- ============================================================================

CREATE TABLE IF NOT EXISTS demo_sessions (
  id            CHAR(36)     NOT NULL PRIMARY KEY,          -- = JWT `sid` claim
  admin_id      INT          NOT NULL,
  started_at    DATETIME(3)  NOT NULL,
  last_seen_at  DATETIME(3)  NOT NULL,
  expires_at    DATETIME(3)  NOT NULL,                      -- hard 2h cap
  ended_at      DATETIME(3)  NULL,
  end_reason    ENUM('logout','expired','abandoned','restore_failed')
                             NULL,
  status        ENUM('active','ended','expired','restore_failed')
                             NOT NULL DEFAULT 'active',
  created_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
                             ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX idx_demo_sessions_admin  (admin_id),
  INDEX idx_demo_sessions_status (status),
  CONSTRAINT fk_demo_sessions_admin
    FOREIGN KEY (admin_id) REFERENCES admins (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Single-row lock table. `active_session_id` holds the claim on the ONE
-- mutable demo slot; `restore_in_progress` serializes baseline restorations.
-- All claims use atomic conditional UPDATEs (affected-rows decides), so the
-- invariant holds even with several backend processes.
CREATE TABLE IF NOT EXISTS demo_locks (
  id                  TINYINT     NOT NULL PRIMARY KEY,    -- always 1
  active_session_id   CHAR(36)    NULL,
  restore_in_progress TINYINT(1)  NOT NULL DEFAULT 0,
  updated_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
                                  ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO demo_locks (id, active_session_id, restore_in_progress)
VALUES (1, NULL, 0);

ALTER TABLE admins
  ADD COLUMN is_demo TINYINT(1) NOT NULL DEFAULT 0;
