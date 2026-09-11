const DEFAULT_TTL_MS = 10 * 60 * 1000; // 10 minutes
const store = new Map();

function normalizePhone(phone) {
  return String(phone || "").trim();
}

function makeKey(userType, phone) {
  return `${userType}:${normalizePhone(phone)}`;
}

function issueOtp(userType, phone, ttlMs = DEFAULT_TTL_MS) {
  const clean = normalizePhone(phone);
  if (!clean) return null;

  const code = Math.floor(100000 + Math.random() * 900000).toString();
  store.set(makeKey(userType, clean), {
    code,
    expiresAt: Date.now() + ttlMs,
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
    return false;
  }

  store.delete(key);
  return true;
}

module.exports = { issueOtp, verifyOtp, normalizePhone };
