const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const c = require("../controllers/services.controller");

const router = Router();

router.get("/categories", asyncHandler(c.listCategories));
router.get("/", asyncHandler(c.listServices));

module.exports = router;
