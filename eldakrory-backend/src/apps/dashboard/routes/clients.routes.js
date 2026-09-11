const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const { requireDashboardAuth } = require("../../../middlewares/requireDashboardAuth");

const {
  getAllClients,
  deleteClient,
  createClient,
} = require("../controllers/clients.controller");

const router = Router();

router.get("/", requireDashboardAuth, asyncHandler(getAllClients));
router.post("/", requireDashboardAuth, asyncHandler(createClient));
router.delete("/:id", requireDashboardAuth, asyncHandler(deleteClient));

module.exports = router;
