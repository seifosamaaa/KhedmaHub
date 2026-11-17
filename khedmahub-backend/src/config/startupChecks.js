/**
 * Production startup validation — fail-fast, no secrets ever printed.
 *
 * Development keeps its lighter checks inline in server.js so local setups
 * (root@localhost, empty DB password, etc.) keep working.
 *
 * Production rules enforced here:
 *  - DB_NAME / DB_USER / DB_HOST / DB_PASSWORD: required, non-empty.
 *  - JWT_SECRET_DASHBOARD: required, >= 24 chars.
 *  - CORS_ORIGINS: required allow-list; every entry must be an http(s) origin
 *    without wildcards (an open or wildcarded CORS in production is rejected).
 */

const MIN_JWT_SECRET_LENGTH = 24;

function isOriginValid(origin) {
  if (!origin || String(origin).includes("*")) return false;
  try {
    const u = new URL(origin);
    return (
      (u.protocol === "https:" || u.protocol === "http:") &&
      Boolean(u.hostname) &&
      u.pathname === "/" &&
      !u.search &&
      !u.hash
    );
  } catch {
    return false;
  }
}

/**
 * @param {NodeJS.ProcessEnv | Record<string, string>} env
 * @returns {{ ok: boolean, errors: string[] }}
 */
function validateProductionEnv(env = {}) {
  const errors = [];
  const value = (k) => String(env[k] ?? "").trim();

  for (const key of ["DB_NAME", "DB_USER", "DB_HOST", "JWT_SECRET_DASHBOARD"]) {
    if (!value(key)) errors.push(`${key} is required in production.`);
  }

  if (!String(env.DB_PASSWORD ?? "").trim()) {
    errors.push("DB_PASSWORD is required in production (non-empty).");
  }

  const jwt = value("JWT_SECRET_DASHBOARD");
  if (jwt && jwt.length < MIN_JWT_SECRET_LENGTH) {
    errors.push(
      `JWT_SECRET_DASHBOARD must be at least ${MIN_JWT_SECRET_LENGTH} characters in production.`
    );
  }

  const corsRaw = value("CORS_ORIGINS");
  if (!corsRaw) {
    errors.push(
      "CORS_ORIGINS is required in production (comma-separated dashboard origin allow-list)."
    );
  } else {
    const origins = corsRaw.split(",").map((o) => o.trim()).filter(Boolean);
    if (origins.length === 0) {
      errors.push("CORS_ORIGINS contains no usable origins.");
    }
    for (const origin of origins) {
      if (!isOriginValid(origin)) {
        // Origins are configuration, not credentials — safe to echo.
        errors.push(
          `CORS_ORIGINS entry is not a valid http(s) origin (wildcards are rejected): ${origin}`
        );
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

module.exports = { validateProductionEnv, isOriginValid, MIN_JWT_SECRET_LENGTH };
