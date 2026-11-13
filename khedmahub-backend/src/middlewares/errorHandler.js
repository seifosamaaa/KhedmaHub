/**
 * Central error handler:
 * - Logs the full error server-side only
 * - Maps known Sequelize errors to meaningful 4xx statuses
 * - Never leaks internal error details (SQL, schema, stack) to clients
 */
const isProduction = String(process.env.NODE_ENV).toLowerCase() === "production";

function errorHandler(err, req, res, next) {
  console.error("❌ Error:", err);

  let status = err.statusCode || 500;
  let message = err.message || "Server error";

  // Map common Sequelize failures to client-safe statuses and messages.
  if (err.name === "SequelizeUniqueConstraintError") {
    status = 409;
    message = "A record with these values already exists.";
  } else if (err.name === "SequelizeForeignKeyConstraintError") {
    status = 409;
    message = "This record is referenced by other data and cannot be changed.";
  } else if (err.name === "SequelizeValidationError" || err.name === "SequelizeDatabaseError") {
    status = 400;
    message = isProduction ? "Invalid request data." : message;
  }

  // 5xx responses must never echo internals.
  if (status >= 500) {
    message = isProduction ? "Server error." : message;
  }

  res.status(status).json({ message });
}

module.exports = { errorHandler };
