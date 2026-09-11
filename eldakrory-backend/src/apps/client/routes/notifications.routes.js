const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const { requireClientAuth } = require("../../../middlewares/requireClientAuth");
const c = require("../controllers/notifications.controller");

const router = Router();

router.use(requireClientAuth);
router.get("/", asyncHandler(c.list));
router.post("/:id/read", asyncHandler(c.markRead));

module.exports = router;
