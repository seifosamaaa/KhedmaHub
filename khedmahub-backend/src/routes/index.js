/**
 * /api router
 * - mounts the dashboard router
 *
 * NOTE (scope change): the Client App (/api/client) and Provider App
 * (/api/provider) sub-apps were removed from the product. The database
 * tables they used (clients, providers, requests, reviews, etc.) are
 * preserved and remain managed through /api/dashboard.
 */
const { Router } = require("express");

const dashboardRoutes = require("../apps/dashboard/routes");

const router = Router();

router.use("/dashboard", dashboardRoutes);

module.exports = router;
