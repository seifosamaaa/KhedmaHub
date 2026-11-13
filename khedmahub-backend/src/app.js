/**
 * Express App:
 * - Security headers
 * - Rate limiting (global + strict on auth)
 * - CORS (origin allow-list via env)
 * - JSON parsing
 * - API routes
 * - 404 + error handler
 */
const express = require("express");
const cors = require("cors");
const rateLimit = require("express-rate-limit");

const apiRoutes = require("./routes");
const { notFound } = require("./middlewares/notFound");
const { errorHandler } = require("./middlewares/errorHandler");
const { sequelize } = require("./models");

const app = express();

// ---- Trust proxy: when deployed behind a reverse proxy (nginx etc.), rate
// limiting and IP logging must see the real client IP. Enable explicitly via
// TRUST_PROXY=true so dev setups are unaffected.
if (String(process.env.TRUST_PROXY).toLowerCase() === "true") {
  app.set("trust proxy", 1);
}

// ---- Minimal security headers (no extra dependency needed).
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()"
  );
  next();
});

// ---- CORS: allow-list via CORS_ORIGINS (comma-separated). Unset = open CORS
// (development convenience); production deployments MUST set it.
const corsOrigins = String(process.env.CORS_ORIGINS || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

const isProduction = String(process.env.NODE_ENV).toLowerCase() === "production";
if (isProduction && corsOrigins.length === 0) {
  // Loud but non-fatal: an unset allow-list in production accepts requests
  // from any origin. Set CORS_ORIGINS to the dashboard's exact origin.
  console.warn(
    "⚠ CORS_ORIGINS is not set — CORS is open to any origin. Set it to the dashboard origin before going live."
  );
}

app.use(
  corsOrigins.length > 0
    ? cors({ origin: corsOrigins })
    : cors()
);

app.use(express.json({ limit: "1mb" }));

// ---- Rate limiting.
// Global limiter: generous ceiling against abusive traffic.
const globalLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Too many requests, please try again later." },
});
app.use(globalLimiter);

// NOTE: the strict auth limiter is applied per-route inside each app's
// auth.routes.js (src/middlewares/authRateLimiter.js) so that normal
// authenticated traffic (e.g. /dashboard/auth/users CRUD) is not throttled.

// ---- Health check (verifies DB connectivity, reports without leaking errors).
app.get("/health", async (req, res) => {
  try {
    await sequelize.authenticate();
    res.json({ ok: true, db: "up" });
  } catch {
    res.status(503).json({ ok: false, db: "down" });
  }
});

app.use("/api", apiRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
