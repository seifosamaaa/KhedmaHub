
const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const { requireDashboardAuth } = require("../../../middlewares/requireDashboardAuth");
const c = require("../controllers/catalog.controller");

const router = Router();

// Every catalog endpoint requires a valid Dashboard token.
//
// AUTHORIZATION MODEL (final, owner-approved 2026-11): the ONLY permission
// difference between role "admin" and role "user" is Users Management.
// Every Dashboard user may view AND manage all catalog resources.
router.use(requireDashboardAuth);

// Read access is available to authenticated Dashboard users.
router.get("/craft-categories", asyncHandler(c.listCraftCategories));
router.get("/service-categories", asyncHandler(c.listServiceCategories));
router.get("/public-services", asyncHandler(c.listPublicServices));

// Create, update, and delete operations are available to all Dashboard users.
router.post(
  "/craft-categories",
  asyncHandler(c.createCraftCategory)
);
router.put(
  "/craft-categories/:id",
  asyncHandler(c.updateCraftCategory)
);
router.delete(
  "/craft-categories/:id",
  asyncHandler(c.deleteCraftCategory)
);

router.post(
  "/service-categories",
  asyncHandler(c.createServiceCategory)
);
router.put(
  "/service-categories/:id",
  asyncHandler(c.updateServiceCategory)
);
router.delete(
  "/service-categories/:id",
  asyncHandler(c.deleteServiceCategory)
);

router.post(
  "/public-services",
  asyncHandler(c.createPublicService)
);
router.put(
  "/public-services/:id",
  asyncHandler(c.updatePublicService)
);
router.delete(
  "/public-services/:id",
  asyncHandler(c.deletePublicService)
);

module.exports = router;
