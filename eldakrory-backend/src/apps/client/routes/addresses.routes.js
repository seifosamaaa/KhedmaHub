const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const { requireClientAuth } = require("../../../middlewares/requireClientAuth");
const c = require("../controllers/addresses.controller");

const router = Router();
router.use(requireClientAuth);

router.get("/", asyncHandler(c.list));
router.post("/", asyncHandler(c.create));
router.put("/:id", asyncHandler(c.update));
router.delete("/:id", asyncHandler(c.remove));
router.post("/:id/default", asyncHandler(c.setDefault));

module.exports = router;
