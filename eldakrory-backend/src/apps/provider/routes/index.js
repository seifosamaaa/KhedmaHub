/**
 * Provider routes index
 */
const { Router } = require("express");

const authRoutes = require("./auth.routes");
const requestsRoutes = require("./requests.routes");
const profileRoutes = require("./profile.routes");
const notificationsRoutes = require("./notifications.routes");
const reviewsRoutes = require("./reviews.routes");
const clientsRoutes = require("./clients.routes");

const router = Router();

router.use("/auth", authRoutes);
router.use("/requests", requestsRoutes);
router.use("/profile", profileRoutes);
router.use("/notifications", notificationsRoutes);
router.use("/reviews", reviewsRoutes);
router.use("/clients", clientsRoutes);

module.exports = router;
