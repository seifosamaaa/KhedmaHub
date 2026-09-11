const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const { requireClientAuth } = require("../../../middlewares/requireClientAuth");
const c = require("../controllers/requests.controller");

const router = Router();

router.use(requireClientAuth);

router.post("/", asyncHandler(c.createRequest));
router.get("/", asyncHandler(c.listMyRequests));
router.get("/:id", asyncHandler(c.getRequestDetails)); // shows phone only if accepted
router.post("/:id/confirm", asyncHandler(c.confirmCompletion));
router.post("/:id/rate", asyncHandler(c.rateRequest));
router.post("/:id/cancel", asyncHandler(c.cancelRequest));
router.post("/:id/price/accept", asyncHandler(c.acceptPriceOffer));
router.post("/:id/price/reject", asyncHandler(c.rejectPriceOffer));


module.exports = router;
