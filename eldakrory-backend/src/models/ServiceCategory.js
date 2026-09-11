const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  /**
   * ServiceCategory:
   * - restaurants / pharmacies / supermarkets ...
   */
  return sequelize.define(
    "ServiceCategory",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      name: { type: DataTypes.STRING(120), allowNull: false, unique: true },
      slug: { type: DataTypes.STRING(120), allowNull: false, unique: true },
    },
    { tableName: "service_categories", timestamps: true }
  );
};
