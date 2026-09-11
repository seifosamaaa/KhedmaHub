const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const { requireClientAuth } = require("../../../middlewares/requireClientAuth");
const c = require("../controllers/favorites.controller");

const router = Router();
router.use(requireClientAuth);

router.get("/", asyncHandler(c.list));
router.post("/toggle", asyncHandler(c.toggle));

module.exports = router;
