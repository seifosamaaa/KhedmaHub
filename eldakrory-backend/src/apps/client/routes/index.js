/**
 * Client routes index
 */
const { Router } = require("express");

const authRoutes = require("./auth.routes");
const craftsRoutes = require("./crafts.routes");
const servicesRoutes = require("./services.routes");
const requestsRoutes = require("./requests.routes");
const profileRoutes = require("./profile.routes");
const addressesRoutes = require("./addresses.routes");
const favoritesRoutes = require("./favorites.routes");
const providersRoutes = require("./providers.routes");
const notificationsRoutes = require("./notifications.routes");

const router = Router();

router.use("/auth", authRoutes);
router.use("/crafts", craftsRoutes);
router.use("/services", servicesRoutes);
router.use("/requests", requestsRoutes);
router.use("/profile", profileRoutes);
router.use("/addresses", addressesRoutes);
router.use("/favorites", favoritesRoutes);
router.use("/providers", providersRoutes);
router.use("/notifications", notificationsRoutes);

module.exports = router;
