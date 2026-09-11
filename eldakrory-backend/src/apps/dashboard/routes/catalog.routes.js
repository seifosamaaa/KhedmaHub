// catalog.routes.js
const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const { requireDashboardAuth } = require("../../../middlewares/requireDashboardAuth");
const c = require("../controllers/catalog.controller");

const router = Router();
router.use(requireDashboardAuth);

/**
 * Craft Categories (نقاش/نجار/مكوجي...)
 */
router.get("/craft-categories", asyncHandler(c.listCraftCategories));
router.post("/craft-categories", asyncHandler(c.createCraftCategory));
router.put("/craft-categories/:id", asyncHandler(c.updateCraftCategory));
router.delete("/craft-categories/:id", asyncHandler(c.deleteCraftCategory));



/**
 * Service Categories (مطاعم/صيدليات/سوبرماركت)
 */
router.get("/service-categories", asyncHandler(c.listServiceCategories));
router.post("/service-categories", asyncHandler(c.createServiceCategory));
router.put("/service-categories/:id", asyncHandler(c.updateServiceCategory));
router.delete("/service-categories/:id", asyncHandler(c.deleteServiceCategory));

/**
 * Public Services (مطاعم داخل المطاعم / سوبرماركت داخل سوبرماركت...)
 */
router.get("/public-services", asyncHandler(c.listPublicServices)); // ?categoryId=&search=&area=
router.post("/public-services", asyncHandler(c.createPublicService));
router.put("/public-services/:id", asyncHandler(c.updatePublicService));
router.delete("/public-services/:id", asyncHandler(c.deletePublicService));




module.exports = router;
