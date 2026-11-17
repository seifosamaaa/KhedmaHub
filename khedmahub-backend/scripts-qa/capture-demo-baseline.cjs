// scripts-qa/capture-demo-baseline.cjs
// Captures the APPROVED demo dataset into seed/demo-baseline.json.
//
// Safety:
//  - Refuses to run without --confirm-db=<name> matching the connected DB.
//  - Strips passwordHash columns (bcrypt hashes are never published).
//  - Never touches `admins`.
// Refresh procedure: apply enrich-demo-data.cjs if needed, then re-run this.
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { sequelize } = require("../src/models");
const { QueryTypes } = require("sequelize");
const { DEMO_TABLES, STRIPPED_COLUMNS } = require("../src/utils/demoRestore");

const expectDb = (process.argv.find((a) => a.startsWith("--confirm-db=")) || "").split("=")[1];
const OUT = path.join(__dirname, "..", "seed", "demo-baseline.json");

(async () => {
  try {
    await sequelize.authenticate();
    const [{ db }] = await sequelize.query("SELECT DATABASE() AS db", { type: QueryTypes.SELECT });
    if (!expectDb) {
      console.error("ABORT: pass --confirm-db=<database name> to prove the target DB.");
      process.exit(1);
    }
    if (db !== expectDb) {
      console.error(`ABORT: connected DB "${db}" != expected "${expectDb}"`);
      process.exit(1);
    }
    console.log(`Capturing baseline from confirmed DB: ${db}`);

    const tables = [];
    const summary = {};
    for (const name of DEMO_TABLES) {
      let rows = await sequelize.query(`SELECT * FROM \`${name}\``, { type: QueryTypes.SELECT });
      // Normalize dates to ISO and strip sensitive columns.
      rows = rows.map((row) => {
        const out = {};
        for (const [k, v] of Object.entries(row)) {
          if (STRIPPED_COLUMNS.has(k)) {
            out[k] = null;
            continue;
          }
          out[k] = v instanceof Date ? v : v;
        }
        return out;
      });
      tables.push({ name, rows });
      summary[name] = rows.length;
      console.log(`  ${name}: ${rows.length} rows`);
    }

    const payload = {
      version: 1,
      capturedAt: new Date().toISOString(),
      sourceDb: db,
      tables,
    };
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify(payload, null, 1));
    console.log(`Baseline written: ${OUT}`);
    console.log(JSON.stringify(summary));
  } catch (e) {
    console.error("CAPTURE_ERROR:", e.message);
    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
})();
