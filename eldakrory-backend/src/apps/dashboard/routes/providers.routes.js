// // src/apps/dashboard/routes/providers.routes.js
// const { Router } = require("express");
// const { asyncHandler } = require("../../../utils/asyncHandler");
// const { requireDashboardAuth } = require("../../../middlewares/requireDashboardAuth");
// const c = require("../controllers/providers.controller");

// const router = Router();
// router.use(requireDashboardAuth);

// router.get("/", asyncHandler(c.listProviders)); // ?status=pending|active|rejected

// // ✅ NEW: create provider from dashboard
// router.post("/", asyncHandler(c.createProvider));

// router.get("/:id", asyncHandler(c.getProvider));
// router.post("/:id/approve", asyncHandler(c.approve));
// router.post("/:id/reject", asyncHandler(c.reject));

// router.post("/:id/block", asyncHandler(c.block));
// router.post("/:id/unblock", asyncHandler(c.unblock));

// module.exports = router;




// src/apps/dashboard/routes/providers.routes.js
const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const { requireDashboardAuth } = require("../../../middlewares/requireDashboardAuth");
const c = require("../controllers/providers.controller");

const router = Router();
router.use(requireDashboardAuth);

// =====================
// Craft Categories
// =====================
router.get("/craft-categories", asyncHandler(c.listCraftCategories));
router.post("/craft-categories", asyncHandler(c.createCraftCategory));
router.patch("/craft-categories/:id", asyncHandler(c.updateCraftCategory));
router.delete("/craft-categories/:id", asyncHandler(c.deleteCraftCategory));

// =====================
// Providers
// =====================
router.get("/", asyncHandler(c.listProviders));
router.post("/", asyncHandler(c.createProvider));

router.get("/:id/document", asyncHandler(c.getProviderDocument));
router.get("/:id", asyncHandler(c.getProvider));

router.post("/:id/approve", asyncHandler(c.approveProvider));
router.post("/:id/reject", asyncHandler(c.rejectProvider));
router.post("/:id/block", asyncHandler(c.blockProvider));
router.post("/:id/unblock", asyncHandler(c.unblockProvider));


module.exports = router;