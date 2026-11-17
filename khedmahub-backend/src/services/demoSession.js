// src/services/demoSession.js
// Public demo session lifecycle.
//
// Concurrency model — DB-backed, correct across multiple backend instances
// and server restarts (NOT an in-process mutex):
//
//   demo_locks (single row, id=1):
//     - active_session_id   : atomic claim on the ONE mutable demo slot.
//         claim   -> UPDATE ... SET active_session_id=:sid
//                    WHERE id=1 AND active_session_id IS NULL
//         release -> UPDATE ... SET active_session_id=NULL
//                    WHERE id=1 AND active_session_id=:sid
//     - restore_in_progress : atomic flag serializing baseline restorations.
//
//   demo_sessions: per-session lifecycle rows (id == JWT `sid` claim).
//
// Ordering invariant: a session is released ONLY AFTER its baseline
// restoration succeeded. That closes the logout/login race — the next visitor
// can never claim the slot on top of a mutated dataset.
// If restoration fails, the slot stays held (`restore_failed`) and the demo
// locks out rather than serving mutated data; recovery retries the restore.

const crypto = require("crypto");
const { Sequelize, QueryTypes } = require("sequelize");
const { sequelize } = require("../models");
const { restoreBaseline } = require("../utils/demoRestore");

const INACTIVITY_MS = 30 * 60 * 1000; // 30 minutes
const MAX_LIFETIME_MS = 2 * 60 * 60 * 1000; // 2 hours
const SWEEP_INTERVAL_MS = 60 * 1000; // 60 seconds

const NOW = "CURRENT_TIMESTAMP(3)";
const INACTIVITY_US = INACTIVITY_MS * 1000; // MariaDB INTERVAL ... MICROSECOND

/** Atomically claim the single demo slot. */
async function claimSlot(sessionId) {
  const [, meta] = await sequelize.query(
    `UPDATE demo_locks
        SET active_session_id = :sid, updated_at = ${NOW}
      WHERE id = 1 AND active_session_id IS NULL`,
    { replacements: { sid: sessionId }, type: Sequelize.UPDATE }
  );
  return meta.affectedRows > 0;
}

/** Release the slot — only the owning session can release it. */
async function releaseSlotById(sessionId) {
  try {
    const [, meta] = await sequelize.query(
      `UPDATE demo_locks
          SET active_session_id = NULL, updated_at = ${NOW}
        WHERE id = 1 AND active_session_id = :sid`,
      { replacements: { sid: sessionId }, type: Sequelize.UPDATE }
    );
    return meta.affectedRows > 0;
  } catch (e) {
    console.error("[demo] slot release error:", e.message);
    return false;
  }
}

/** Atomically acquire the restore flag (instance-safe). */
async function acquireRestoreFlag() {
  const [, meta] = await sequelize.query(
    `UPDATE demo_locks
        SET restore_in_progress = 1, updated_at = ${NOW}
      WHERE id = 1 AND restore_in_progress = 0`,
    { type: Sequelize.UPDATE }
  );
  return meta.affectedRows > 0;
}

async function releaseRestoreFlag() {
  try {
    await sequelize.query(
      `UPDATE demo_locks SET restore_in_progress = 0, updated_at = ${NOW}
        WHERE id = 1`,
      { type: Sequelize.UPDATE }
    );
  } catch (e) {
    console.error("[demo] restore-flag release error:", e.message);
  }
}

/**
 * Create a demo session (claims the slot + writes the lifecycle row).
 * @returns {Promise<{ id: string, expiresAt: Date }>}
 * @throws Error with code 'demo_busy' when another session holds the slot.
 */
async function createSession(adminId) {
  const id = crypto.randomUUID();
  const now = Date.now();
  const startedAt = new Date(now);
  const expiresAt = new Date(now + MAX_LIFETIME_MS);

  // Atomic claim first (single autocommit statement): exactly one claimant
  // wins across all instances.
  const claimed = await claimSlot(id);
  if (!claimed) {
    const err = new Error("demo_busy");
    err.code = "demo_busy";
    throw err;
  }

  try {
    await sequelize.query(
      `INSERT INTO demo_sessions
         (id, admin_id, started_at, last_seen_at, expires_at, status)
       VALUES (:id, :adminId, :startedAt, :startedAt, :expiresAt, 'active')`,
      {
        replacements: { id, adminId, startedAt, expiresAt },
        type: QueryTypes.INSERT,
      }
    );
  } catch (err) {
    // Never leak a claimed slot for a session that failed to persist.
    await releaseSlotById(id);
    throw err;
  }

  return { id, expiresAt };
}

/** Heartbeat: refresh last-seen for an active session. */
async function touchSession(sessionId) {
  await sequelize.query(
    `UPDATE demo_sessions SET last_seen_at = ${NOW}
      WHERE id = :sid AND status = 'active'`,
    { replacements: { sid: sessionId }, type: Sequelize.UPDATE }
  );
}

/** Does a demo token still belong to an active, unexpired session? */
async function isSessionActive(sessionId) {
  const rows = await sequelize.query(
    `SELECT 1 AS ok FROM demo_sessions
      WHERE id = :sid AND status = 'active' AND expires_at > ${NOW}`,
    { replacements: { sid: sessionId }, type: QueryTypes.SELECT }
  );
  return rows.length > 0;
}

/** Can this token (sid + subject) end this demo session? */
async function isSessionOwnedBy(sessionId, adminId) {
  const rows = await sequelize.query(
    `SELECT 1 AS ok FROM demo_sessions
      WHERE id = :sid AND admin_id = :adminId
        AND status IN ('active', 'ended')`,
    { replacements: { sid: sessionId, adminId }, type: QueryTypes.SELECT }
  );
  return rows.length > 0;
}

/**
 * End a session and restore the baseline.
 *
 * Correct order (closes the logout/login race):
 *   1. atomically transition the session out of 'active' (one winner)
 *   2. acquire the restore flag
 *   3. restore the baseline (transactional)
 *   4. release the restore flag
 *   5. release the slot (only on success)
 *
 * @param {string} sessionId
 * @param {'logout'|'expired'|'abandoned'} reason
 * @returns {Promise<{ ended: boolean, restored: boolean }>}
 */
async function endSession(sessionId, reason) {
  // 1. Only ONE caller wins the active -> ended transition.
  const [, meta] = await sequelize.query(
    `UPDATE demo_sessions
        SET status = 'ended', ended_at = ${NOW}, end_reason = :reason
      WHERE id = :sid AND status = 'active'`,
    {
      replacements: { sid: sessionId, reason },
      type: Sequelize.UPDATE,
    }
  );
  if (meta.affectedRows === 0) {
    return { ended: false, restored: false };
  }

  // 2. Restore flag: if another restoration is already running, it will
  //    re-import the same baseline, so this session needs no second pass.
  if (!(await acquireRestoreFlag())) {
    await releaseSlotById(sessionId);
    return { ended: true, restored: true };
  }

  // 3. Restore baseline.
  try {
    await restoreBaseline();
  } catch (err) {
    console.error("[demo] BASELINE RESTORE FAILED:", err.message);
    await releaseRestoreFlag();
    // Mark restore_failed; the slot intentionally stays held so the next
    // visitor cannot start on a mutated dataset. Recovery retries.
    await sequelize.query(
      `UPDATE demo_sessions
          SET status = 'restore_failed'
        WHERE id = :sid AND status = 'ended'`,
      { replacements: { sid: sessionId }, type: Sequelize.UPDATE }
    );
    throw err;
  }

  // 4. Release restore flag.
  await releaseRestoreFlag();

  // 5. Release slot — the demo is safe for the next visitor.
  await releaseSlotById(sessionId);
  return { ended: true, restored: true };
}

/**
 * Sweep active sessions past the hard cap or the inactivity window; each
 * ended session triggers a baseline restore.
 * @returns {Promise<{ swept: number }>}
 */
async function sweepExpiredSessions() {
  const expired = await sequelize.query(
    `SELECT id, (expires_at <= ${NOW}) AS hardCap
       FROM demo_sessions
      WHERE status = 'active'
        AND (expires_at <= ${NOW}
             OR last_seen_at < ${NOW} - INTERVAL ${INACTIVITY_US} MICROSECOND)`,
    { type: QueryTypes.SELECT }
  );

  let swept = 0;
  for (const row of expired) {
    const reason = row.hardCap ? "expired" : "abandoned";
    try {
      const r = await endSession(row.id, reason);
      if (r.ended) swept += 1;
    } catch (err) {
      console.error(`[demo] sweep: could not end session ${row.id}:`, err.message);
    }
  }
  return { swept };
}

/**
 * Startup / interval entry point:
 *  - ends expired/abandoned sessions (with restore),
 *  - retries sessions stuck in 'restore_failed' (slot stays held until the
 *    retry succeeds — protects the dataset).
 */
async function recoverDemoSessions() {
  const { swept } = await sweepExpiredSessions();
  if (swept > 0) console.log(`[demo] swept ${swept} expired/abandoned session(s)`);

  const stuck = await sequelize.query(
    `SELECT id FROM demo_sessions
      WHERE status = 'restore_failed' ORDER BY ended_at ASC`,
    { type: QueryTypes.SELECT }
  );
  for (const row of stuck) {
    try {
      await retryFailedRestore(row.id);
      console.log(`[demo] recovery: restored baseline for session ${row.id}`);
    } catch (err) {
      console.error(`[demo] recovery FAILED for session ${row.id}:`, err.message);
    }
  }
}

/**
 * Retry a failed restoration while keeping the single-slot invariant:
 * release the slot only after the baseline is back in place.
 */
async function retryFailedRestore(sessionId) {
  const [, meta] = await sequelize.query(
    `UPDATE demo_sessions
        SET status = 'ended', end_reason = 'logout'
      WHERE id = :sid AND status = 'restore_failed'`,
    { replacements: { sid: sessionId }, type: Sequelize.UPDATE }
  );
  if (meta.affectedRows === 0) return { restored: false };

  if (!(await acquireRestoreFlag())) {
    // Someone else is restoring; the shared baseline will be back either way.
    await releaseSlotById(sessionId);
    return { restored: true };
  }

  try {
    await restoreBaseline();
    await releaseRestoreFlag();
    await releaseSlotById(sessionId);
    return { restored: true };
  } catch (err) {
    await releaseRestoreFlag();
    await sequelize.query(
      `UPDATE demo_sessions SET status = 'restore_failed' WHERE id = :sid`,
      { replacements: { sid: sessionId }, type: Sequelize.UPDATE }
    );
    throw err;
  }
}

/** Is the demo slot currently occupied? (public status endpoint) */
async function getDemoAvailability() {
  const rows = await sequelize.query(
    `SELECT l.active_session_id, s.expires_at, s.last_seen_at
       FROM demo_locks l
       LEFT JOIN demo_sessions s ON s.id = l.active_session_id
      WHERE l.id = 1`,
    { type: QueryTypes.SELECT }
  );
  const r = rows[0];
  if (!r || !r.active_session_id) {
    return { available: true, busyUntil: null };
  }
  // Worst case for the visitor: hard cap, or inactivity window from the
  // last activity — whichever comes first in real life.
  const hardCap = r.expires_at ? new Date(r.expires_at).getTime() : 0;
  const idleCutoff = r.last_seen_at
    ? new Date(r.last_seen_at).getTime() + INACTIVITY_MS
    : Date.now() + INACTIVITY_MS;
  const busyUntil = Math.max(Date.now() + 1000, Math.min(hardCap || Infinity, idleCutoff));
  return { available: false, busyUntil: new Date(busyUntil).toISOString() };
}

/** Start the sweeper; the first pass doubles as restart recovery. */
function startDemoSweeper() {
  const run = async () => {
    try {
      await recoverDemoSessions();
    } catch (err) {
      console.error("[demo] sweeper error:", err.message);
    }
  };
  setTimeout(run, 3000);
  const timer = setInterval(run, SWEEP_INTERVAL_MS);
  timer.unref?.();
  return timer;
}

module.exports = {
  INACTIVITY_MS,
  MAX_LIFETIME_MS,
  createSession,
  touchSession,
  isSessionActive,
  isSessionOwnedBy,
  endSession,
  sweepExpiredSessions,
  recoverDemoSessions,
  getDemoAvailability,
  startDemoSweeper,
};
