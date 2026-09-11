const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  /**
   * CraftCategory:
   * - نقاش / نجار / سباك ... etc
   */
  return sequelize.define(
    "CraftCategory",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      name: { type: DataTypes.STRING(120), allowNull: false, unique: true },
      slug: { type: DataTypes.STRING(120), allowNull: false, unique: true },
      basePrice: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    },
    { tableName: "craft_categories", timestamps: true }
  );
};
