/**
 * Startup schema preflight for the orderNumber feature.
 *
 * This is READ-ONLY: it never creates, alters or drops schema objects. It
 * exists so a developer who has not applied `npm run db:migrate` gets a clear,
 * actionable message instead of a raw Sequelize ER_KEY_COLUMN_DOES_NOT_EXIST
 * error from sync()'s implicit index reconciliation.
 */

const EXPECTED_INDEX = "service_requests_order_number_unique";

/**
 * Inspect the configured database and report whether the orderNumber column
 * and its canonical unique index are present.
 *
 * @param {object} [sequelize] Sequelize instance (defaults to the app instance).
 * @returns {Promise<{hasTable:boolean, hasColumn:boolean, hasIndex:boolean, ok:boolean, missing:string[]}>}
 */
async function checkOrderNumberSchema(sequelize) {
  if (!sequelize) {
    sequelize = require("../models").sequelize;
  }

  const [tableRows] = await sequelize.query(
    "SELECT TABLE_NAME FROM information_schema.TABLES " +
      "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'service_requests' LIMIT 1"
  );
  const hasTable = tableRows.length > 0;

  const [columnRows] = await sequelize.query(
    "SELECT COLUMN_NAME FROM information_schema.COLUMNS " +
      "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'service_requests' " +
      "AND COLUMN_NAME = 'orderNumber' LIMIT 1"
  );
  const hasColumn = columnRows.length > 0;

  const [indexRows] = await sequelize.query(
    "SELECT INDEX_NAME FROM information_schema.STATISTICS " +
      "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'service_requests' " +
      "AND INDEX_NAME = :idx AND NON_UNIQUE = 0 LIMIT 1",
    { replacements: { idx: EXPECTED_INDEX } }
  );
  const hasIndex = indexRows.length > 0;

  const missing = [];
  if (!hasTable) missing.push("table `service_requests` is missing (database not initialized)");
  if (!hasColumn) missing.push("column `service_requests`.`orderNumber` is missing");
  if (!hasIndex) missing.push(`unique index \`${EXPECTED_INDEX}\` is missing`);

  return { hasTable, hasColumn, hasIndex, ok: missing.length === 0, missing };
}

/**
 * Human-readable, actionable message for a failed preflight.
 */
function formatPreflightError(result) {
  const lines = ["Database schema is not ready for the Orders feature:"];
  for (const item of result.missing) lines.push("  - " + item);
  lines.push("Fix: take a backup (for existing databases), then run `npm run db:migrate`, then restart.");
  lines.push("Do NOT use DB_SYNC_ALTER=true as a workaround — it can create a second unique key.");
  return lines.join("\n");
}

module.exports = { checkOrderNumberSchema, formatPreflightError, EXPECTED_INDEX };
