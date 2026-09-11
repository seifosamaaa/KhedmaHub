/**
 * /api router
 * - mounts client/provider/dashboard routers
 */
const { Router } = require("express");

const clientRoutes = require("../apps/client/routes");
const providerRoutes = require("../apps/provider/routes");
const dashboardRoutes = require("../apps/dashboard/routes");

const router = Router();

router.use("/client", clientRoutes);
router.use("/provider", providerRoutes);
router.use("/dashboard", dashboardRoutes);

module.exports = router;
