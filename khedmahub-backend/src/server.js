/**
 * Entry point:
 * - Validate env
 * - Connect DB
 * - Sync models (never with `alter` in production)
 * - Auto seed (dev only, explicitly enabled)
 * - Start HTTP server + graceful shutdown
 */
require("dotenv").config();

const app = require("./app");
const { sequelize } = require("./models");
const { runAutoSeed } = require("./seed");
const {
  checkOrderNumberSchema,
  formatPreflightError,
} = require("./config/schemaPreflight");

const PORT = process.env.PORT || 4000;
const isProduction = String(process.env.NODE_ENV).toLowerCase() === "production";

// ---- Fail fast when required configuration is missing.
if (isProduction) {
  // Production: full fail-fast validation (DB host/password, CORS allow-list,
  // JWT secret strength). Errors are printed without echoing any secret.
  const { validateProductionEnv } = require("./config/startupChecks");
  const validation = validateProductionEnv(process.env);
  if (!validation.ok) {
    console.error("Production configuration is invalid:");
    for (const e of validation.errors) console.error("  - " + e);
    process.exit(1);
  }
} else {
  // Development: light checks only — local setups legitimately run with an
  // empty DB password and root@localhost.
  const requiredEnv = ["DB_NAME", "DB_USER", "JWT_SECRET_DASHBOARD"];
  const missing = requiredEnv.filter((k) => !process.env[k]);
  if (missing.length > 0) {
    console.error("Missing required environment variables:", missing.join(", "));
    process.exit(1);
  }
}
// Auto-seed creates an admin with a known .env password — never in production,
// even if someone forgets to remove AUTO_SEED from the env file.
if (isProduction && String(process.env.AUTO_SEED).toLowerCase() === "true") {
  console.warn("⚠️  AUTO_SEED is ignored in production.");
}

async function start() {
  try {
    await sequelize.authenticate();

    // Order-number schema preflight: fail early with an actionable message
    // instead of letting sync() try to create the unique index on a table that
    // has no `orderNumber` column (ER_KEY_COLUMN_DOES_NOT_EXIST).
    const schema = await checkOrderNumberSchema(sequelize);
    if (!schema.ok) {
      console.error("❌ " + formatPreflightError(schema));
      process.exit(1);
    }

    // Schema drift via sync({ alter }) is a dev convenience only. In production
    // it is forcibly ignored — use migrations instead.
    let alter = String(process.env.DB_SYNC_ALTER).toLowerCase() === "true";
    if (alter && isProduction) {
      console.warn("⚠️  DB_SYNC_ALTER is ignored in production — run migrations instead.");
      alter = false;
    }
    await sequelize.sync({ alter });

    await runAutoSeed();

    const server = app.listen(PORT, () => {
      console.log(`✅ API running on port ${PORT} (${process.env.NODE_ENV || "development"})`);
    });

    // ---- Graceful shutdown: stop accepting new connections, close the server,
    // then close the DB pool.
    const shutdown = async (signal) => {
      console.log(`\n${signal} received — shutting down...`);
      server.close(async () => {
        try {
          await sequelize.close();
          console.log("✅ Graceful shutdown complete.");
          process.exit(0);
        } catch (err) {
          console.error("❌ Error while closing DB:", err);
          process.exit(1);
        }
      });
      // Force-exit if connections refuse to drain.
      setTimeout(() => {
        console.error("❌ Forced shutdown after timeout.");
        process.exit(1);
      }, 10_000).unref();
    };
    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));
  } catch (err) {
    console.error("❌ Failed to start server:", err);
    process.exit(1);
  }
}

start();
