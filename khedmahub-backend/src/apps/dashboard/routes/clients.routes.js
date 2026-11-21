
const { Router } = require("express");
const { asyncHandler } = require("../../../utils/asyncHandler");
const { requireDashboardAuth } = require("../../../middlewares/requireDashboardAuth");

const {
  getAllClients,
  deleteClient,
  createClient,
  updateClient,
} = require("../controllers/clients.controller");

const router = Router();

// All client-management endpoints require Dashboard authentication.
//
// AUTHORIZATION MODEL (final, owner-approved 2026-11): the ONLY permission
// difference between role "admin" and role "user" is Users Management.
// Every Dashboard user may view AND manage clients — no extra role check here.
router.use(requireDashboardAuth);

// Viewing clients is available to authenticated Dashboard users.
router.get("/", asyncHandler(getAllClients));

// Creating and deleting clients are available to all Dashboard users
// (business data; Users Management is the only admin-only surface).
router.post("/", asyncHandler(createClient));

// Editing business data is available to every authenticated Dashboard user.
router.patch("/:id", asyncHandler(updateClient));

router.delete("/:id", asyncHandler(deleteClient));

module.exports = router;
