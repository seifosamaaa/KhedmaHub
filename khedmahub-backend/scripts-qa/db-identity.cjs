// Verify DB identity + dataset counts (prints NO secrets)
require("dotenv").config();
const { sequelize } = require("../src/models");
const { QueryTypes } = require("sequelize");

(async () => {
  try {
    await sequelize.authenticate();
    const [id] = await sequelize.query(
      "SELECT DATABASE() AS db, @@hostname AS host, @@port AS port", { type: QueryTypes.SELECT }
    );
    const tables = [
      "admins","clients","client_addresses","client_favorites","client_reviews",
      "providers","provider_documents","provider_reviews","craft_categories",
      "service_categories","public_services","service_requests","notifications",
    ];
    const counts = {};
    for (const t of tables) {
      try {
        const [r] = await sequelize.query(`SELECT COUNT(*) AS c FROM \`${t}\``, { type: QueryTypes.SELECT });
        counts[t] = r.c;
      } catch (e) { counts[t] = "MISSING"; }
    }
    const [admins] = await sequelize.query(
      "SELECT id, email, role, is_demo IS NOT NULL AS hasDemoCol FROM admins LIMIT 5", { type: QueryTypes.SELECT }
    ).catch(() => [[]]);
    const [statuses] = await sequelize.query(
      "SELECT status, COUNT(*) AS c FROM service_requests GROUP BY status", { type: QueryTypes.SELECT }
    ).catch(() => [[]]);
    console.log(JSON.stringify({ identity: id, counts, adminSample: admins.map(a => ({ id: a.id, email: a.email, role: a.role })), statuses }, null, 1));
  } catch (e) {
    console.error("DB_ERROR:", e.message);
  } finally {
    await sequelize.close();
  }
})();
