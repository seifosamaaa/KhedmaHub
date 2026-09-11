const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const { requireProviderAuth } = require("../../../middlewares/requireProviderAuth");
const c = require("../controllers/auth.controller");

const router = Router();

router.post("/register", asyncHandler(c.register));
router.post("/login", asyncHandler(c.login));
router.post("/forgot", asyncHandler(c.requestPasswordOtp));
router.post("/reset", asyncHandler(c.resetPassword));
router.post("/change-password", requireProviderAuth, asyncHandler(c.changePassword));

module.exports = router;
