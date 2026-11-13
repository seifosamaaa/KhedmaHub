const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  /**
   * PublicService:
   * - restaurants/pharmacies/supermarkets entries (view only)
   */
  return sequelize.define(
    "PublicService",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      categoryId: { type: DataTypes.INTEGER, allowNull: false },

      name: { type: DataTypes.STRING(160), allowNull: false },
      phone: { type: DataTypes.STRING(30), allowNull: true },

      area: { type: DataTypes.STRING(120), allowNull: true },
      address: { type: DataTypes.STRING(255), allowNull: true },
      lat: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
      lng: { type: DataTypes.DECIMAL(10, 7), allowNull: true },

      openFrom: { type: DataTypes.STRING(10), allowNull: true },
      openTo: { type: DataTypes.STRING(10), allowNull: true },
      menuUrl: { type: DataTypes.STRING(255), allowNull: true },

      ratingAvg: { type: DataTypes.FLOAT, allowNull: false, defaultValue: 0 },
      ratingCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    },
    {
      tableName: "public_services",
      timestamps: true,
      indexes: [{ fields: ["categoryId"] }, { fields: ["area"] }],
    }
  );
};
