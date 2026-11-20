/**
 * Canonical dashboard status lists.
 *
 * Single source of truth so the requests list/stats endpoint, the overview
 * aggregates, and their tests cannot drift. The order mirrors the DB enum and
 * is also the order used when rendering status breakdowns.
 */

const REQUEST_STATUSES = Object.freeze([
  "pending",
  "accepted",
  "rejected",
  "awaiting_client_confirmation",
  "completed",
  "cancelled",
]);

const REQUEST_STATUS_SET = new Set(REQUEST_STATUSES);

const PROVIDER_STATUSES = Object.freeze(["pending", "active", "rejected"]);

/** Zero-filled counts object for every request status (all six keys always present). */
function emptyRequestStatusCounts() {
  return REQUEST_STATUSES.reduce((acc, status) => {
    acc[status] = 0;
    return acc;
  }, {});
}

/** Zero-filled counts object for every provider status. */
function emptyProviderStatusCounts() {
  return PROVIDER_STATUSES.reduce((acc, status) => {
    acc[status] = 0;
    return acc;
  }, {});
}

module.exports = {
  REQUEST_STATUSES,
  REQUEST_STATUS_SET,
  PROVIDER_STATUSES,
  emptyRequestStatusCounts,
  emptyProviderStatusCounts,
};
