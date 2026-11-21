
const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const { requireDashboardAuth } = require("../../../middlewares/requireDashboardAuth");
const c = require("../controllers/requests.controller");

const router = Router();

// Every request-management endpoint requires Dashboard authentication.
//
// AUTHORIZATION MODEL (final, owner-approved 2026-11): the ONLY permission
// difference between role "admin" and role "user" is Users Management.
// Every Dashboard user may view AND manage requests (create, change status,
// delete) — no extra role checks here.
router.use(requireDashboardAuth);

// Reading requests, statistics, history, and details.
router.get("/stats", asyncHandler(c.stats));
router.get("/history/client/:clientId", asyncHandler(c.clientHistory));
router.get("/history/provider/:providerId", asyncHandler(c.providerHistory));
router.get("/", asyncHandler(c.listRequests));
router.get("/:id", asyncHandler(c.getRequest));

// Creating requests and changing their status are available to all Dashboard
// users (status-transition rules are enforced in the controller).
router.post(
  "/",
  asyncHandler(c.createRequest)
);
// Administrative full edit. Distinct from the workflow transition route below.
router.patch(
  "/:id",
  asyncHandler(c.updateRequest)
);
// Note-only edit; status remains governed by the dedicated transition route.
router.patch(
  "/:id/note",
  asyncHandler(c.updateNote)
);
router.patch(
  "/:id/status",
  asyncHandler(c.setStatus)
);
router.delete(
  "/:id",
  asyncHandler(c.deleteRequest)
);

module.exports = router;
