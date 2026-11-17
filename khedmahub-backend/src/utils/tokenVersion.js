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

/** Increment (i.e. revoke all outstanding tokens) — no-op without the column.
 * Accepts an optional Sequelize transaction so the increment can be committed
 * atomically together with the account update that caused it. */
async function bumpTokenVersion(adminId, options = {}) {
  if (!(await columnReady())) return false;
  await sequelize.query(
    "UPDATE admins SET tokenVersion = COALESCE(tokenVersion, 0) + 1 WHERE id = ?",
    { replacements: [adminId], transaction: options.transaction }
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

/**
 * Existence check for the token subject: tokens issued for an admin account
 * that has since been deleted must be rejected at the middleware level
 * (otherwise deleted accounts keep passing authentication until expiry).
 */
async function adminExists(adminId) {
  const [rows] = await sequelize.query("SELECT COUNT(*) AS c FROM admins WHERE id = ?", {
    replacements: [adminId],
  });
  return Number(rows[0]?.c) > 0;
}

/**
 * Consolidated per-request auth lookup (one query, one round-trip).
 * Distinguishes the three middleware outcomes without leaking why:
 *   - { exists: false } → account deleted → generic 401
 *   - { exists: true, valid: true }  → session ok
 *   - { exists: true, valid: false } → version mismatch (revoked) → session 401
 * Pre-migration fallback: single COUNT only; validity keeps the exact legacy
 * semantics (column absent ⇒ stored version 0 ⇒ only tv-less/`tv:0` tokens pass).
 */
async function getAuthState(adminId, claimedTv) {
  if (await columnReady()) {
    const [rows] = await sequelize.query(
      "SELECT COUNT(*) AS e, COALESCE(tokenVersion, 0) AS v FROM admins WHERE id = ?",
      { replacements: [adminId] }
    );
    const row = rows[0];
    if (!row || Number(row.e) === 0) return { exists: false, valid: false };
    const valid = claimedTv === undefined ? true : Number(row.v) === Number(claimedTv);
    return { exists: true, valid };
  }
  const [rows] = await sequelize.query("SELECT COUNT(*) AS e FROM admins WHERE id = ?", {
    replacements: [adminId],
  });
  const exists = Number(rows[0]?.e) > 0;
  const valid = exists && (claimedTv === undefined || Number(claimedTv) === 0);
  return { exists, valid };
}

module.exports = { getTokenVersion, bumpTokenVersion, isSessionValid, adminExists, getAuthState };
