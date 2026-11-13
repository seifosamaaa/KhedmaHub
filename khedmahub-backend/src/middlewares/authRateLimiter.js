/**
 * Strict rate limiter for authentication-sensitive endpoints
 * (login / register / forgot / reset / change-password).
 * Applied per-route in auth.routes.js — NOT to the whole auth mount, because
 * the dashboard auth mount also carries user-management routes (/auth/users)
 * that normal admin sessions call constantly.
 */
const rateLimit = require("express-rate-limit");

const authLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { message: "Too many attempts, please try again later." },
});

module.exports = { authLimiter };
