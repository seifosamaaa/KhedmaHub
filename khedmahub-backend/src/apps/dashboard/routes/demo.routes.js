// src/apps/dashboard/routes/demo.routes.js
const { Router } = require("express");

const demoController = require("../controllers/demo.controller");
const { asyncHandler } = require("../../../utils/asyncHandler");
const { requireDashboardAuth } = require("../../../middlewares/requireDashboardAuth");
const { authLimiter } = require("../../../middlewares/authRateLimiter");

const router = Router();

// Public (rate-limited): the login page reads demo credentials/availability.
router.get("/info", authLimiter, asyncHandler(demoController.info));
router.get("/status", authLimiter, asyncHandler(demoController.status));

// Authenticated: ends ONLY the caller's own demo session.
router.post("/logout", requireDashboardAuth, asyncHandler(demoController.logout));

module.exports = router;
