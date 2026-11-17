// Inspect dataset for PII/quality (emails masked in output)
require("dotenv").config();
const { sequelize } = require("../src/models");
const { QueryTypes } = require("sequelize");

const mask = (e) => (e ? String(e).replace(/^(.{2}).*(@.*)$/, "$1***$2") : null);

(async () => {
  try {
    await sequelize.authenticate();
    const out = {};

    out.admins = (await sequelize.query("SELECT id, email, role FROM admins", { type: QueryTypes.SELECT }))
      .map(a => ({ id: a.id, email: mask(a.email), role: a.role }));

    out.clients = (await sequelize.query("SELECT id, name, phone, email, area, ratingAvg FROM clients", { type: QueryTypes.SELECT }))
      .map(c => ({ id: c.id, name: c.name, email: mask(c.email), phone: c.phone ? String(c.phone).slice(0, 3) + "***" : null }));

    out.providers = (await sequelize.query("SELECT id, name, phone, status, area FROM providers", { type: QueryTypes.SELECT }))
      .map(p => ({ id: p.id, name: p.name, email: null, phone: p.phone ? String(p.phone).slice(0, 3) + "***" : null, status: p.status }));

    out.requests = (await sequelize.query("SELECT id, status, COUNT(*) OVER () AS total FROM service_requests ORDER BY id LIMIT 12", { type: QueryTypes.SELECT }));

    out.sampleClient = (await sequelize.query("SELECT * FROM clients LIMIT 1", { type: QueryTypes.SELECT }))[0];
    out.sampleRequest = (await sequelize.query("SELECT * FROM service_requests LIMIT 1", { type: QueryTypes.SELECT }))[0];
    out.craftCats = await sequelize.query("SELECT id, name FROM craft_categories", { type: QueryTypes.SELECT });
    out.svcCats = await sequelize.query("SELECT id, name FROM service_categories", { type: QueryTypes.SELECT });
    out.services = (await sequelize.query("SELECT id, name, categoryId, area FROM public_services", { type: QueryTypes.SELECT }));

    console.log(JSON.stringify(out, null, 1));
  } catch (e) {
    console.error("DB_ERROR:", e.message);
  } finally {
    await sequelize.close();
  }
})();
