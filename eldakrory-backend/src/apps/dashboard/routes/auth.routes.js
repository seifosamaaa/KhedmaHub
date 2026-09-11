const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const { requireDashboardAuth } = require("../../../middlewares/requireDashboardAuth");
const { requireDashboardRole } = require("../../../middlewares/requireDashboardRole");
const c = require("../controllers/auth.controller");

const router = Router();

// Auth
router.post("/login", asyncHandler(c.login));
router.get("/me", requireDashboardAuth, asyncHandler(c.me));

// Users (Admins) -> only role=admin
router.get("/users", requireDashboardAuth, requireDashboardRole(["admin"]), asyncHandler(c.getAllUsers));
router.post("/users", requireDashboardAuth, requireDashboardRole(["admin"]), asyncHandler(c.createUser));
router.put("/users/:id", requireDashboardAuth, requireDashboardRole(["admin"]), asyncHandler(c.updateUser));
router.delete("/users/:id", requireDashboardAuth, requireDashboardRole(["admin"]), asyncHandler(c.deleteUser));

module.exports = router;
