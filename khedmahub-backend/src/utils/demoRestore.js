// src/utils/demoRestore.js
// Baseline restoration for the public demo dataset.
//
// Contract:
//  - Restores ONLY the demo business tables listed in DEMO_TABLES.
//  - NEVER touches `admins` (the owner account and the demo account itself
//    survive every restoration).
//  - Runs in ONE transaction on ONE connection: deletes children first,
//    re-inserts parents first, so foreign keys are respected without
//    disabling FK checks.
//  - Rolls back completely if any step fails.
//  - The caller must hold the DB-backed restore flag (demo_locks), which is
//    correct across backend instances and restarts.
//
// Baseline file: seed/demo-baseline.json (captured from the approved demo
// dataset by scripts-qa/capture-demo-baseline.cjs — see DEPLOYMENT.md).

const path = require("path");
const fs = require("fs");
const { sequelize } = require("../models");

// Insert order = FK-dependency order (parents before children).
const DEMO_TABLES = [
  "craft_categories",
  "service_categories",
  "providers",
  "clients",
  "public_services",
  "service_requests",
  "client_addresses",
  "client_favorites",
  "provider_documents",
  "provider_reviews",
  "client_reviews",
  "notifications",
];

// Columns that must never be published in the baseline artifact. At restore
// time they are written as NULL (the client/provider login feature is not
// part of the dashboard product).
const STRIPPED_COLUMNS = new Set(["passwordHash"]);

function loadBaseline() {
  const file = path.join(__dirname, "..", "..", "seed", "demo-baseline.json");
  if (!fs.existsSync(file)) {
    throw new Error("demo-baseline.json is missing — capture it first (see DEPLOYMENT.md)");
  }
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!parsed || !Array.isArray(parsed.tables)) {
    throw new Error("demo-baseline.json has an unexpected shape");
  }
  return parsed;
}

function toSqlLiteral(v) {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return v ? "1" : "0";
  // Strings: ISO dates are accepted by MariaDB DATETIME(3); escape the rest.
  const s = String(v).replace(/\\/g, "\\\\").replace(/'/g, "''");
  return `'${s}'`;
}

/**
 * Restore the demo business tables to the baseline dataset.
 * MUST be called while the caller holds the restore flag
 * (demo_locks.restore_in_progress), which serializes concurrent restorations.
 * @returns {Promise<{ restoredTables: string[] }>}
 */
async function restoreBaseline() {
  const baseline = loadBaseline();

  const byName = new Map(baseline.tables.map((t) => [t.name, t.rows]));
  for (const name of DEMO_TABLES) {
    if (!byName.has(name)) {
      throw new Error(`baseline is missing table "${name}" — recapture the baseline`);
    }
  }

  const t = await sequelize.transaction({
    // Isolation level doesn't matter much here (full rewrite under the
    // restore flag), but READ COMMITTED avoids long gap locks.
    isolationLevel: "READ COMMITTED",
  });

  try {
    // Delete children first (reverse dependency order).
    for (const name of [...DEMO_TABLES].reverse()) {
      await sequelize.query(`DELETE FROM \`${name}\``, { transaction: t });
    }

    // Re-insert parents first (dependency order).
    for (const name of DEMO_TABLES) {
      const rows = byName.get(name) || [];
      if (rows.length === 0) continue;

      // Column list comes from the baseline itself (captured from the DB).
      const cols = Object.keys(rows[0]).filter((c) => !STRIPPED_COLUMNS.has(c));
      const colSql = cols.map((c) => `\`${c}\``).join(", ");

      const chunks = [];
      let values = [];
      for (const row of rows) {
        values.push(
          `(${cols.map((c) => toSqlLiteral(row[c])).join(", ")})`
        );
        if (values.length >= 200) {
          chunks.push(values.join(", "));
          values = [];
        }
      }
      if (values.length) chunks.push(values.join(", "));

      for (const chunk of chunks) {
        await sequelize.query(
          `INSERT INTO \`${name}\` (${colSql}) VALUES ${chunk}`,
          { transaction: t }
        );
      }
    }

    await t.commit();
    return { restoredTables: DEMO_TABLES.length };
  } catch (err) {
    try {
      await t.rollback();
    } catch {
      /* transaction already closed */
    }
    throw err;
  }
}

module.exports = { restoreBaseline, DEMO_TABLES, STRIPPED_COLUMNS };
