/**
 * Session-revocation support ("tokenVersion").
 *
 * Design: an integer `admins.tokenVersion` is embedded in every dashboard JWT
 * (`tv` claim) at login. Changing a password bumps the stored version, so all
 * previously issued tokens fail the middleware check and their holders are
 * logged out.
 *
 * Compatibility: the column may not exist yet (migration
 * `migrations/2026-11-12-add-token-version.sql` is PREPARED, not executed).
 * Until it is applied, the check is skipped gracefully and behaves as version
 * 0 everywhere — no code change is needed when the migration runs.
 */
const { sequelize } = require("../config/db");

let columnExists = null; // cached after first check

async function columnReady() {
  if (columnExists !== null) return columnExists;
  try {
    const [rows] = await sequelize.query(
      "SELECT COUNT(*) AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'admins' AND COLUMN_NAME = 'tokenVersion'"
    );
    columnExists = Number(rows[0]?.c) > 0;
  } catch {
    columnExists = false;
  }
  return columnExists;
}

/** Version stored for an admin id (0 while the column does not exist). */
async function getTokenVersion(adminId) {
  if (!(await columnReady())) return 0;
  const [rows] = await sequelize.query(
    "SELECT COALESCE(tokenVersion, 0) AS v FROM admins WHERE id = ?",
    { replacements: [adminId] }
  );
  return Number(rows[0]?.v ?? 0);
}

/** Increment (i.e. revoke all outstanding tokens) — no-op without the column. */
async function bumpTokenVersion(adminId) {
  if (!(await columnReady())) return false;
  await sequelize.query(
    "UPDATE admins SET tokenVersion = COALESCE(tokenVersion, 0) + 1 WHERE id = ?",
    { replacements: [adminId] }
  );
  return true;
}

/**
 * Middleware-level check: false when the account's stored version no longer
 * matches the `tv` claim in the token (i.e. the session was revoked).
 */
async function isSessionValid(adminId, claimedTv) {
  if (claimedTv === undefined) return true; // legacy token without tv claim
  const current = await getTokenVersion(adminId);
  return current === Number(claimedTv);
}

module.exports = { getTokenVersion, bumpTokenVersion, isSessionValid };
