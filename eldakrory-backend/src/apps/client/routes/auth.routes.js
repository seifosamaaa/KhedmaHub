const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const { requireClientAuth } = require("../../../middlewares/requireClientAuth");
const c = require("../controllers/auth.controller");

const router = Router();

router.post("/register", asyncHandler(c.register));
router.post("/login", asyncHandler(c.login));
router.post("/forgot", asyncHandler(c.requestPasswordOtp));
router.post("/reset", asyncHandler(c.resetPassword));
router.post("/change-password", requireClientAuth, asyncHandler(c.changePassword));

module.exports = router;
