const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const { requireClientAuth } = require("../../../middlewares/requireClientAuth");
const c = require("../controllers/profile.controller");

const router = Router();
router.use(requireClientAuth);

router.get("/", asyncHandler(c.getProfile));
router.put("/", asyncHandler(c.updateProfile));

module.exports = router;
