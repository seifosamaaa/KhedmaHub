/**
 * Production startup configuration validation (M2/M3 hardening).
 * Pure unit tests — no server, no database, no network.
 *
 * Covers:
 *  - valid production configuration passes
 *  - missing DB_NAME/DB_USER/DB_HOST/DB_PASSWORD/JWT_SECRET_DASHBOARD rejected
 *  - short JWT secret rejected
 *  - missing/empty/wildcard/invalid CORS_ORIGINS rejected
 * Run: node tests/startup-config.test.cjs
 */
const { validateProductionEnv, isOriginValid, MIN_JWT_SECRET_LENGTH } = require("../src/config/startupChecks");

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log("PASS", name); }
  else { fail++; console.log("FAIL", name, extra !== undefined ? JSON.stringify(extra).slice(0, 200) : ""); }
}

const BASE = {
  NODE_ENV: "production",
  DB_NAME: "db", DB_USER: "app", DB_HOST: "db.internal", DB_PASSWORD: "strong-secret",
  JWT_SECRET_DASHBOARD: "x".repeat(MIN_JWT_SECRET_LENGTH),
  CORS_ORIGINS: "https://dashboard.example.com",
};

// 1) valid configuration passes
check("valid production config accepted", validateProductionEnv(BASE).ok === true);

// 2) every required variable is enforced
for (const key of ["DB_NAME", "DB_USER", "DB_HOST", "DB_PASSWORD", "JWT_SECRET_DASHBOARD"]) {
  const env = { ...BASE }; delete env[key];
  const v = validateProductionEnv(env);
  check(`${key} missing → rejected`, v.ok === false && v.errors.some((e) => e.includes(key)), v);
}

// 3) weak JWT secret rejected
check(
  "short JWT secret rejected",
  validateProductionEnv({ ...BASE, JWT_SECRET_DASHBOARD: "tooshort" }).errors.some((e) => e.includes("JWT_SECRET_DASHBOARD"))
);

// 4) CORS_ORIGINS required in production
check(
  "CORS_ORIGINS missing → rejected",
  validateProductionEnv({ ...BASE, CORS_ORIGINS: "" }).errors.some((e) => e.startsWith("CORS_ORIGINS"))
);

// 5) wildcard origins rejected (no open CORS in production)
check(
  "wildcard CORS origin rejected",
  validateProductionEnv({ ...BASE, CORS_ORIGINS: "*" }).errors.some((e) => e.includes("wildcard") || e.includes("not a valid"))
);

// 6) non-http(s) origin rejected
check(
  "ftp:// origin rejected",
  validateProductionEnv({ ...BASE, CORS_ORIGINS: "ftp://dashboard.example.com" }).ok === false
);

// 7) mixed list: one bad origin rejects the whole configuration
check(
  "one invalid origin in list → rejected",
  validateProductionEnv({ ...BASE, CORS_ORIGINS: "https://ok.example.com, http*://bad" }).ok === false
);

// 8) multiple valid origins accepted
check(
  "multiple valid origins accepted",
  validateProductionEnv({ ...BASE, CORS_ORIGINS: "https://a.example.com, https://b.example.com" }).ok === true
);

// 9) origin validator sanity (unit)
check("isOriginValid: https ok", isOriginValid("https://x.com") === true);
check("isOriginValid: http ok", isOriginValid("http://localhost:4200") === true);
check("isOriginValid: wildcard no", isOriginValid("https://*.x.com") === false);
check("isOriginValid: garbage no", isOriginValid("not a url") === false);

// 10) whitespace-only required values treated as missing
check(
  "whitespace-only DB_PASSWORD rejected",
  validateProductionEnv({ ...BASE, DB_PASSWORD: "   " }).ok === false
);

console.log(`\n===== ${pass} passed, ${fail} failed =====`);
process.exit(fail ? 1 : 0);
