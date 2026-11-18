// scripts-qa/apply-remove-demo-migration.cjs — ONE-TIME cleanup applier.
// Applies migrations/2026-11-18-remove-demo-session.sql to the LOCAL dev DB.
// Guards:
//   * --confirm-db=<name> must match DATABASE() exactly.
//   * Verifies the demo admin row identity before the DELETE runs.
//   * Refuses to run if the DB is not the expected local dev database.
// Usage: node scripts-qa/apply-remove-demo-migration.cjs --confirm-db=dakrory_backend
require("dotenv").config();
const fs = require("fs");
const { sequelize } = require("../src/models");
const { QueryTypes } = require("sequelize");

const expectDb = (process.argv.find((a) => a.startsWith("--confirm-db=")) || "").split("=")[1];

(async () => {
  try {
    await sequelize.authenticate();
    const [{ db, ver }] = await sequelize.query(
      "SELECT DATABASE() AS db, VERSION() AS ver", { type: QueryTypes.SELECT }
    );
    if (!expectDb || db !== expectDb) {
      console.error(`ABORT: connected DB "${db}" != expected "${expectDb}"`);
      process.exit(1);
    }
    console.log(`Target DB confirmed: ${db} (${ver})`);

    // ---- Verify demo admin identity BEFORE any destructive statement ----
    const demo = await sequelize.query(
      "SELECT id, email, role, is_demo FROM admins WHERE email = 'demo@khedmahub.com'",
      { type: QueryTypes.SELECT }
    );
    if (demo.length !== 1 || demo[0].id !== 109 || demo[0].role !== "user" || demo[0].is_demo !== 1) {
      console.error("ABORT: demo admin row identity mismatch — got:", JSON.stringify(demo));
      process.exit(1);
    }
    console.log(`Demo admin row verified: id=${demo[0].id} email=${demo[0].email} role=${demo[0].role} is_demo=${demo[0].is_demo}`);

    // ---- Parse statements (strip comment lines, split on ;) ----
    const sql = fs.readFileSync("migrations/2026-11-18-remove-demo-session.sql", "utf8");
    const stripped = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
    const stmts = stripped.split(";").map((s) => s.trim()).filter((s) => s);
    for (const s of stmts) {
      await sequelize.query(s);
      console.log("OK:", s.split("\n")[0].slice(0, 60));
    }

    // ---- Post-apply verification ----
    const post = await sequelize.query(
      `SELECT
         (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('demo_sessions','demo_locks')) AS demoTables,
         (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='admins' AND COLUMN_NAME='is_demo') AS isDemoCol,
         (SELECT COUNT(*) FROM admins WHERE email='demo@khedmahub.com') AS demoAdmin,
         (SELECT COUNT(*) FROM admins) AS adminsTotal,
         (SELECT COUNT(*) FROM clients) AS clients,
         (SELECT COUNT(*) FROM providers) AS providers,
         (SELECT COUNT(*) FROM service_requests) AS requests,
         (SELECT COUNT(*) FROM client_addresses) AS addresses`,
      { type: QueryTypes.SELECT }
    );
    console.log("POST-APPLY:", JSON.stringify(post[0]));
    const p = post[0];
    if (Number(p.demoTables) !== 0 || Number(p.isDemoCol) !== 0 || Number(p.demoAdmin) !== 0) {
      console.error("CLEANUP INCOMPLETE");
      process.exitCode = 1;
    } else if (Number(p.clients) !== 16 || Number(p.providers) !== 14 || Number(p.requests) !== 25 || Number(p.addresses) !== 3) {
      console.error("BUSINESS DATA COUNT MISMATCH — expected 16/14/25/3");
      process.exitCode = 1;
    } else {
      console.log("Cleanup verified: demo objects gone, business data intact.");
    }
  } catch (e) {
    console.error("MIGRATION_ERROR:", e.message);
    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
})();
