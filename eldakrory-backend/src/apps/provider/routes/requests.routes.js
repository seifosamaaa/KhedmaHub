const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const { requireProviderAuth } = require("../../../middlewares/requireProviderAuth");
const c = require("../controllers/requests.controller");

const router = Router();
router.use(requireProviderAuth);

router.get("/", asyncHandler(c.listMyRequests));
router.post("/:id/accept", asyncHandler(c.accept));
router.post("/:id/reject", asyncHandler(c.reject));
router.post("/:id/complete", asyncHandler(c.complete));

module.exports = router;
