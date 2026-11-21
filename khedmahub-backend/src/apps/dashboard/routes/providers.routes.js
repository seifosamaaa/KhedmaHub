const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const {
  requireDashboardAuth,
} = require("../../../middlewares/requireDashboardAuth");
const c = require("../controllers/providers.controller");

const router = Router();

// Every provider-management endpoint requires Dashboard authentication.
//
// AUTHORIZATION MODEL (final, owner-approved 2026-11): the ONLY permission
// difference between role "admin" and role "user" is Users Management.
// Every Dashboard user may view AND manage providers (create, approve,
// reject, block/unblock, delete, view identity documents) — no extra
// role checks here.
router.use(requireDashboardAuth);

// Craft category reads are available to authenticated Dashboard users.
router.get("/craft-categories", asyncHandler(c.listCraftCategories));

// Craft category mutations are available to all Dashboard users.
router.post(
  "/craft-categories",
  asyncHandler(c.createCraftCategory)
);

router.patch(
  "/craft-categories/:id",
  asyncHandler(c.updateCraftCategory)
);

router.delete(
  "/craft-categories/:id",
  asyncHandler(c.deleteCraftCategory)
);

// Provider reads are available to authenticated Dashboard users.
router.get("/", asyncHandler(c.listProviders));

// Identity documents are part of provider management — available to all
// authenticated Dashboard users (the Dashboard is an internal staff tool).
router.get(
  "/:id/document",
  asyncHandler(c.getProviderDocument)
);

router.get("/:id", asyncHandler(c.getProvider));

// Provider creation and status changes are available to all Dashboard users.
router.post(
  "/",
  asyncHandler(c.createProvider)
);

// Profile edits use an explicit allowlist in the controller; dedicated
// status/blocking actions below remain the only way to change those fields.
router.patch(
  "/:id",
  asyncHandler(c.updateProvider)
);

router.post(
  "/:id/approve",
  asyncHandler(c.approveProvider)
);

router.post(
  "/:id/reject",
  asyncHandler(c.rejectProvider)
);

router.post(
  "/:id/block",
  asyncHandler(c.blockProvider)
);

router.post(
  "/:id/unblock",
  asyncHandler(c.unblockProvider)
);

// Provider deletion is available to all Dashboard users (guarded against
// deleting records with history — see the controller).
router.delete(
  "/:id",
  asyncHandler(c.deleteProvider)
);

module.exports = router;
