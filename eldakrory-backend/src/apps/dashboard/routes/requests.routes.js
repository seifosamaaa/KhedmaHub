// requests.routes.js
const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const { requireDashboardAuth } = require("../../../middlewares/requireDashboardAuth");
const c = require("../controllers/requests.controller");

const router = Router();
router.use(requireDashboardAuth);


// list
router.get("/", asyncHandler(c.listRequests)); // ?status=&clientId=&providerId=&craftCategoryId=&area=&q=

// ✅ create (NEW) - for Postman testing
router.post("/", asyncHandler(c.createRequest));

// ✅ stats BEFORE "/:id"
router.get("/stats", asyncHandler(c.stats));

// ✅ history BEFORE "/:id"
router.get("/history/client/:clientId", asyncHandler(c.clientHistory));
router.get("/history/provider/:providerId", asyncHandler(c.providerHistory));

// ✅ status change (needed by frontend quick actions)
router.patch("/:id/status", asyncHandler(c.setStatus));

// ✅ delete (needed by frontend)
router.delete("/:id", asyncHandler(c.deleteRequest));

// details (MUST be last)
router.get("/:id", asyncHandler(c.getRequest));

module.exports = router;
