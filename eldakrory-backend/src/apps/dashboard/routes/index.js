// routes/index.js
const { Router } = require("express");

const authRoutes = require("./auth.routes");
const providersRoutes = require("./providers.routes");
const clientsRoutes = require("./clients.routes");
const catalogRoutes = require("./catalog.routes");
const requestsRoutes = require("./requests.routes");

const router = Router();

router.use("/auth", authRoutes);
router.use("/providers", providersRoutes);
router.use("/clients", clientsRoutes);
router.use("/catalog", catalogRoutes);
router.use("/requests", requestsRoutes);

module.exports = router;
