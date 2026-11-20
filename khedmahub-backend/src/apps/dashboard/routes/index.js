// routes/index.js
const { Router } = require("express");

const authRoutes = require("./auth.routes");
const providersRoutes = require("./providers.routes");
const clientsRoutes = require("./clients.routes");
const catalogRoutes = require("./catalog.routes");
const requestsRoutes = require("./requests.routes");
const searchController = require("../controllers/search.controller");
const overviewController = require("../controllers/overview.controller");
const { asyncHandler } = require("../../../utils/asyncHandler");
const { requireDashboardAuth } = require("../../../middlewares/requireDashboardAuth");

const router = Router();

router.use("/auth", authRoutes);
router.use("/providers", providersRoutes);
router.use("/clients", clientsRoutes);
router.use("/catalog", catalogRoutes);
router.use("/requests", requestsRoutes);

// Unified dashboard search (one endpoint, role-aware, parameterized LIKE).
router.get("/search", requireDashboardAuth, asyncHandler(searchController.globalSearch));

// Dashboard Home overview: read-only aggregates for the landing page.
// Any authenticated Dashboard account may read it (no admin-only role gate);
// individual Dashboard account records are never included.
router.get("/overview", requireDashboardAuth, asyncHandler(overviewController.getOverview));

module.exports = router;
