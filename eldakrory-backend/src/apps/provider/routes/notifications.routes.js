const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const { requireProviderAuth } = require("../../../middlewares/requireProviderAuth");
const c = require("../controllers/notifications.controller");

const router = Router();

router.use(requireProviderAuth);
router.get("/", asyncHandler(c.list));
router.post("/:id/read", asyncHandler(c.markRead));

module.exports = router;
