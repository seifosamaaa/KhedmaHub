const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const { requireProviderAuth } = require("../../../middlewares/requireProviderAuth");
const c = require("../controllers/reviews.controller");

const router = Router();
router.use(requireProviderAuth);

router.get("/:id/reviews", asyncHandler(c.listClientReviews));

module.exports = router;
