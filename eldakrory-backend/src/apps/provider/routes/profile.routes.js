const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const { requireProviderAuth } = require("../../../middlewares/requireProviderAuth");
const c = require("../controllers/profile.controller");

const router = Router();
router.use(requireProviderAuth);

router.get("/", asyncHandler(c.getProfile));
router.put("/", asyncHandler(c.updateProfile));

module.exports = router;
