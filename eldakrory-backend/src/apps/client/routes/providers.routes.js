const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const c = require("../controllers/providers.controller");

const router = Router();

router.get("/:id", asyncHandler(c.getProvider));
router.get("/:id/reviews", asyncHandler(c.listProviderReviews));
router.get("/:id/availability", asyncHandler(c.getAvailability));

module.exports = router;
