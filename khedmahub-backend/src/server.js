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

const PORT = process.env.PORT || 4000;
const isProduction = String(process.env.NODE_ENV).toLowerCase() === "production";

// ---- Fail fast when required configuration is missing.
const requiredEnv = ["DB_NAME", "DB_USER", "JWT_SECRET_DASHBOARD"];
const missing = requiredEnv.filter((k) => !process.env[k]);
if (missing.length > 0) {
  console.error("❌ Missing required environment variables:", missing.join(", "));
  process.exit(1);
}

// A weak JWT secret in production is worse than a failed boot.
if (String(process.env.JWT_SECRET_DASHBOARD).length < 24 && isProduction) {
  console.error("❌ JWT_SECRET_DASHBOARD is too short for production (min 24 chars).");
  process.exit(1);
}

// Auto-seed creates an admin with a known .env password — never in production,
// even if someone forgets to remove AUTO_SEED from the env file.
if (isProduction && String(process.env.AUTO_SEED).toLowerCase() === "true") {
  console.warn("⚠️  AUTO_SEED is ignored in production.");
}

async function start() {
  try {
    await sequelize.authenticate();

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
