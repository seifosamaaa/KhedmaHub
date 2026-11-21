/**
 * KhedmaHub lightweight migration runner.
 *
 * Usage:  npm run db:migrate
 *
 * Responsibilities:
 *   1. Load .env (never prints secrets).
 *   2. Create the `schema_migrations` tracking table (idempotent).
 *   3. Initialize a brand-new database with Sequelize create-only sync.
 *      Existing databases are NEVER synced here — their column/index changes
 *      come from reviewed SQL migrations, applied in order below.
 *   4. Apply the active migrations that are not yet recorded. Each SQL file is
 *      itself guarded so a partially-applied migration can be safely re-run.
 *   5. Record successful migrations in `schema_migrations`.
 *   6. Post-flight verification of the orderNumber column + unique index and
 *      the provider adminRatingOverride column.
 *
 * Only `ACTIVE_MIGRATIONS` are auto-applied. Older `PREPARED — NOT EXECUTED`
 * files require explicit owner approval and are intentionally left untouched.
 */

require("dotenv").config();

const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");

const ROOT = path.resolve(__dirname, "..");
const MIGRATIONS_DIR = path.join(ROOT, "migrations");
const TRACKING_TABLE = "schema_migrations";
const EXPECTED_INDEX = "service_requests_order_number_unique";

// Migrations this runner is authorized to apply automatically. Other *.sql
// files in migrations/ remain manual / approval-gated and are NOT applied.
const ACTIVE_MIGRATIONS = [
  "2026-11-21-add-provider-admin-rating-override.sql",
  "2026-11-21-add-service-request-order-number.sql",
];

function dbConfig() {
  for (const key of ["DB_NAME", "DB_USER", "DB_HOST"]) {
    if (!process.env[key]) {
      throw new Error(`Missing required environment variable: ${key}`);
    }
  }
  return {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME,
    multipleStatements: true,
  };
}

/**
 * Verify the final orderNumber schema. Exported for use by tests/preflight.
 * Throws a descriptive Error when verification fails.
 */
async function verifyOrderNumberSchema(conn) {
  const [[col]] = await conn.query(
    "SELECT COUNT(*) AS n FROM information_schema.COLUMNS " +
      "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'service_requests' " +
      "AND COLUMN_NAME = 'orderNumber'"
  );
  if (col.n !== 1) {
    throw new Error("Postflight failed: service_requests.orderNumber column is missing.");
  }

  const [[idx]] = await conn.query(
    "SELECT COUNT(*) AS n FROM information_schema.STATISTICS " +
      "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'service_requests' " +
      "AND INDEX_NAME = ? AND NON_UNIQUE = 0",
    [EXPECTED_INDEX]
  );
  if (idx.n !== 1) {
    throw new Error(`Postflight failed: unique index \`${EXPECTED_INDEX}\` is missing.`);
  }

  const [[missing]] = await conn.query(
    "SELECT COUNT(*) AS n FROM `service_requests` " +
      "WHERE `orderNumber` IS NULL OR `orderNumber` = ''"
  );
  if (missing.n !== 0) {
    throw new Error(`Postflight failed: ${missing.n} row(s) have no orderNumber.`);
  }

  const [[dups]] = await conn.query(
    "SELECT COUNT(*) AS n FROM (" +
      "SELECT `orderNumber` FROM `service_requests` " +
      "WHERE `orderNumber` IS NOT NULL AND `orderNumber` <> '' " +
      "GROUP BY `orderNumber` HAVING COUNT(*) > 1" +
      ") AS d"
  );
  if (dups.n !== 0) {
    throw new Error(`Postflight failed: ${dups.n} duplicate orderNumber value(s) found.`);
  }
}

/** Verify the provider admin rating override column. Exported for tests. */
async function verifyProviderRatingOverrideSchema(conn) {
  const [[col]] = await conn.query(
    "SELECT COUNT(*) AS n FROM information_schema.COLUMNS " +
      "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'providers' " +
      "AND COLUMN_NAME = 'adminRatingOverride'"
  );
  if (col.n !== 1) {
    throw new Error("Postflight failed: providers.adminRatingOverride column is missing.");
  }
}

async function tableExists(conn, tableName) {
  const [[row]] = await conn.query(
    "SELECT COUNT(*) AS n FROM information_schema.TABLES " +
      "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
    [tableName]
  );
  return row.n > 0;
}

async function isApplied(conn, name) {
  const [[row]] = await conn.query(
    `SELECT COUNT(*) AS n FROM \`${TRACKING_TABLE}\` WHERE \`name\` = ?`,
    [name]
  );
  return row.n > 0;
}

/** Apply pending migrations. Returns a short summary object. */
async function runMigrations() {
  const config = dbConfig();
  const conn = await mysql.createConnection(config);
  const applied = [];
  const skipped = [];

  try {
    // Tracking table first.
    await conn.query(
      `CREATE TABLE IF NOT EXISTS \`${TRACKING_TABLE}\` (
        \`name\` VARCHAR(255) NOT NULL,
        \`applied_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`name\`)
      ) ENGINE=InnoDB`
    );

    // Fresh database: create base tables from the models (create-only).
    const wasFresh = !(await tableExists(conn, "service_requests"));
    if (wasFresh) {
      console.log("Fresh database detected — initializing base tables via Sequelize sync (create only).");
      const { sequelize } = require(path.join(ROOT, "src/models"));
      await sequelize.sync({ alter: false });
      await sequelize.close();
    } else {
      console.log("Existing database detected — applying reviewed SQL migrations only (no sync).");
    }

    // Pre-check duplicates in any pre-existing orderNumber values so we can
    // fail with a clear message before running the migration SQL.
    const [[col]] = await conn.query(
      "SELECT COUNT(*) AS n FROM information_schema.COLUMNS " +
        "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'service_requests' " +
        "AND COLUMN_NAME = 'orderNumber'"
    );
    if (col.n > 0) {
      const [[dup]] = await conn.query(
        "SELECT COUNT(*) AS n FROM (" +
          "SELECT `orderNumber` FROM `service_requests` " +
          "WHERE `orderNumber` IS NOT NULL AND `orderNumber` <> '' " +
          "GROUP BY `orderNumber` HAVING COUNT(*) > 1" +
          ") AS d"
      );
      if (dup.n > 0) {
        throw new Error(
          `Migration aborted: ${dup.n} duplicate orderNumber value(s) already exist in service_requests. ` +
            "Resolve them (or clear orderNumber on the duplicated rows) before running db:migrate."
        );
      }
    }

    // Apply the active migrations in filename order.
    for (const name of ACTIVE_MIGRATIONS.slice().sort()) {
      if (await isApplied(conn, name)) {
        skipped.push(name);
        console.log(`skip (already applied): ${name}`);
        continue;
      }
      const file = path.join(MIGRATIONS_DIR, name);
      if (!fs.existsSync(file)) {
        throw new Error(`Active migration file is missing: ${name}`);
      }
      const sql = fs.readFileSync(file, "utf8");
      try {
        await conn.query(sql);
      } catch (err) {
        throw new Error(`Migration ${name} failed: ${err.code || "SQL_ERROR"} ${err.message}`);
      }
      await conn.query(
        `INSERT INTO \`${TRACKING_TABLE}\` (\`name\`) VALUES (?)`,
        [name]
      );
      applied.push(name);
      console.log(`applied: ${name}`);
    }

    await verifyOrderNumberSchema(conn);
    await verifyProviderRatingOverrideSchema(conn);
    console.log("Verified: orderNumber column + unique index are present and consistent.");
    console.log("Verified: providers.adminRatingOverride column is present.");
    return { applied, skipped, fresh: wasFresh };
  } finally {
    await conn.end();
  }
}

module.exports = {
  runMigrations,
  verifyOrderNumberSchema,
  verifyProviderRatingOverrideSchema,
  EXPECTED_INDEX,
  ACTIVE_MIGRATIONS,
};

if (require.main === module) {
  runMigrations()
    .then(() => {
      console.log("db:migrate complete.");
      process.exit(0);
    })
    .catch((err) => {
      console.error("db:migrate failed:", err.message);
      process.exit(1);
    });
}
