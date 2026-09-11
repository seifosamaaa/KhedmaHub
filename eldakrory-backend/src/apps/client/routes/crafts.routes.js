const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const c = require("../controllers/crafts.controller");

const router = Router();

// list craft categories
router.get("/categories", asyncHandler(c.listCategories));

// list providers by craft category
router.get("/providers", asyncHandler(c.listProviders));

module.exports = router;
