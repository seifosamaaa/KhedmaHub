// Apply the demo-session migration to the DEV database (idempotent).
// Usage: node scripts-qa/apply-demo-migration.cjs --confirm-db dakrory_backend
require("dotenv").config();
const { sequelize } = require("../src/models");
const { QueryTypes } = require("sequelize");

const confirm = process.argv.find((a) => a.startsWith("--confirm-db="));
const expectDb = confirm ? confirm.split("=")[1] : null;

(async () => {
  try {
    await sequelize.authenticate();
    const [{ db, ver }] = await sequelize.query(
      "SELECT DATABASE() AS db, VERSION() AS ver", { type: QueryTypes.SELECT }
    );
    if (expectDb && db !== expectDb) {
      console.error(`ABORT: connected DB "${db}" != expected "${expectDb}"`);
      process.exit(1);
    }
    console.log(`Target DB: ${db} (MySQL ${ver})`);

    const hasCol = async (t, c) => {
      const r = await sequelize.query(
        "SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?",
        { replacements: [t, c], type: QueryTypes.SELECT }
      );
      return r[0].n > 0;
    };

    if (!(await hasCol("admins", "is_demo"))) {
      await sequelize.query("ALTER TABLE admins ADD COLUMN is_demo TINYINT(1) NOT NULL DEFAULT 0");
      console.log("admins.is_demo added");
    } else console.log("admins.is_demo already exists");

    const hasTable = async (t) => {
      const r = await sequelize.query(
        "SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?",
        { replacements: [t], type: QueryTypes.SELECT }
      );
      return r[0].n > 0;
    };

    const sql = require("fs").readFileSync("migrations/2026-11-17-demo-session.sql", "utf8");
    const stripped = sql
      .split("\n")
      .filter((l) => !l.trim().startsWith("--"))
      .join("\n");
    const stmts = stripped.split(";").map((s) => s.trim()).filter((s) => s);

    for (const s of stmts) {
      if (/CREATE TABLE IF NOT EXISTS demo_sessions/i.test(s) && (await hasTable("demo_sessions"))) { console.log("demo_sessions exists"); continue; }
      if (/CREATE TABLE IF NOT EXISTS demo_locks/i.test(s) && (await hasTable("demo_locks"))) { console.log("demo_locks exists"); continue; }
      if (/INSERT IGNORE INTO demo_locks/i.test(s)) {
        await sequelize.query(s.replace(/\s+/g, " "));
        console.log("demo_locks row ensured");
        continue;
      }
      if (/ALTER TABLE admins/i.test(s)) {
        if (await hasCol("admins", "is_demo")) { console.log("admins.is_demo already exists"); continue; }
        await sequelize.query(s);
        console.log("admins.is_demo added");
        continue;
      }
      await sequelize.query(s);
      console.log("OK:", s.slice(0, 50).replace(/\n/g, " "));
    }
  } catch (e) {
    console.error("MIGRATION_ERROR:", e.message);
    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
})();
