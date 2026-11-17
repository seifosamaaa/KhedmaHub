// List FK constraints of the demo-relevant tables
require("dotenv").config();
const { sequelize } = require("../src/models");
const { QueryTypes } = require("sequelize");
(async () => {
  const r = await sequelize.query(
    "SELECT TABLE_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL",
    { type: QueryTypes.SELECT }
  );
  for (const c of r) console.log(`${c.TABLE_NAME}.${c.COLUMN_NAME} -> ${c.REFERENCED_TABLE_NAME}`);
  await sequelize.close();
})();
