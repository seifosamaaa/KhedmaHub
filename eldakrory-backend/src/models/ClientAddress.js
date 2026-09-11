const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  /**
   * ClientAddress:
   * - per-client saved addresses
   * - one default address at a time
   */
  return sequelize.define(
    "ClientAddress",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      clientId: { type: DataTypes.INTEGER, allowNull: false },
      label: { type: DataTypes.STRING(120), allowNull: false },
      fullAddress: { type: DataTypes.STRING(255), allowNull: false },
      city: { type: DataTypes.STRING(120), allowNull: true },
      phone: { type: DataTypes.STRING(30), allowNull: true },
      isDefault: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    },
    { tableName: "client_addresses", timestamps: true }
  );
};
