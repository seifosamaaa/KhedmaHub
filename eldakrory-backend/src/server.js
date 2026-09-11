/**
 * Entry point:
 * - Connect DB
 * - Sync models
 * - Auto seed (dev)
 * - Start HTTP server
 */
require("dotenv").config();

const app = require("./app");
const { sequelize } = require("./models");
const { runAutoSeed } = require("./seed");

const PORT = process.env.PORT || 4000;

async function start() {
  try {
    await sequelize.authenticate();

    const alter = String(process.env.DB_SYNC_ALTER).toLowerCase() === "true";
    await sequelize.sync({ alter });

    // ✅ Auto seed on startup (DEV only + AUTO_SEED=true)
    await runAutoSeed();

    app.listen(PORT, () => {
      console.log(`✅ API running on http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error("❌ Failed to start server:", err);
    process.exit(1);
  }
}

start();
