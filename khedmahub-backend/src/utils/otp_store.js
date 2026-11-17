const crypto = require("crypto");

const DEFAULT_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_FAILED_ATTEMPTS = 5; // brute-force protection: entry is wiped after N wrong codes
const store = new Map();

function normalizePhone(phone) {
  return String(phone || "").trim();
}

function makeKey(userType, phone) {
  return `${userType}:${normalizePhone(phone)}`;
}

/** Drop expired entries so the in-memory stores stay bounded (lazy TTL cleanup). */
function sweepExpired() {
  const now = Date.now();
  for (const [k, v] of store) if (now > v.expiresAt) store.delete(k);
  for (const [k, v] of resetTokens) if (now > v.expiresAt) resetTokens.delete(k);
}

function issueOtp(userType, phone, ttlMs = DEFAULT_TTL_MS) {
  const clean = normalizePhone(phone);
  if (!clean) return null;

  sweepExpired();

  const code = String(crypto.randomInt(100000, 1000000)); // cryptographically secure 6-digit code
  store.set(makeKey(userType, clean), {
    code,
    expiresAt: Date.now() + ttlMs,
    failedAttempts: 0,
    issuedAt: Date.now(),
  });
  return code;
}

function verifyOtp(userType, phone, code) {
  const clean = normalizePhone(phone);
  const key = makeKey(userType, clean);
  const entry = store.get(key);
  if (!entry) return false;

  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return false;
  }

  if (String(code || "").trim() !== entry.code) {
    entry.failedAttempts += 1;
    if (entry.failedAttempts >= MAX_FAILED_ATTEMPTS) {
      // Too many wrong guesses — invalidate the code; the user must request a new one.
      store.delete(key);
    }
    return false;
  }

  store.delete(key);
  return true;
}

function lastIssuedAt(userType, phone) {
  const entry = store.get(makeKey(userType, phone));
  return entry ? entry.issuedAt : null;
}

// ---------------------------------------------------------------------------
// Reset authorization tokens
//
// Flow: POST /auth/verify-reset validates the OTP and returns a short-lived,
// single-use, account-bound reset token. POST /auth/reset REQUIRES that token —
// entering a code alone (or calling /reset directly) never authorizes a change.
// ---------------------------------------------------------------------------
const RESET_TOKEN_TTL_MS = 10 * 60 * 1000; // 10 minutes
const resetTokens = new Map(); // key: `reset-token:${email}` -> { token, expiresAt, used, email }

function issueResetToken(email, ttlMs = RESET_TOKEN_TTL_MS) {
  const clean = normalizePhone(email);
  if (!clean) return null;

  sweepExpired(); // keep unconsumed expired tokens from accumulating forever
  const token = crypto.randomBytes(32).toString("hex"); // 256-bit, unguessable
  resetTokens.set(`reset-token:${clean}`, {
    token,
    email: clean,
    expiresAt: Date.now() + ttlMs,
    used: false,
  });
  return token;
}

/**
 * Validates and consumes (single-use) a reset token for the given account.
 * @returns {{ ok: boolean, reason?: "missing"|"expired"|"used"|"mismatch" }}
 */
function consumeResetToken(email, token) {
  const clean = normalizePhone(email);
  const entry = resetTokens.get(`reset-token:${clean}`);

  if (!entry) return { ok: false, reason: "missing" };
  if (entry.used) return { ok: false, reason: "used" };
  if (Date.now() > entry.expiresAt) {
    resetTokens.delete(`reset-token:${clean}`);
    return { ok: false, reason: "expired" };
  }
  // Constant-time-ish comparison; tokens are 64 hex chars.
  const a = Buffer.from(String(token || ""));
  const b = Buffer.from(entry.token);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, reason: "mismatch" };
  }

  entry.used = true;
  resetTokens.delete(`reset-token:${clean}`);
  return { ok: true };
}

module.exports = {
  issueOtp,
  verifyOtp,
  lastIssuedAt,
  issueResetToken,
  consumeResetToken,
  normalizePhone,
  RESET_TOKEN_TTL_MS,
};
