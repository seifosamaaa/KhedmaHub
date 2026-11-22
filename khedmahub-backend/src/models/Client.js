const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  /**
   * Client:
   * - business/contact record managed by Dashboard users
   * - stores area/address/location
   * - passwordHash is a legacy, nullable field: NULL means no credential.
   *   Clients have no login/session flow in the current product.
   */
  return sequelize.define(
    "Client",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      name: { type: DataTypes.STRING(120), allowNull: false },
      phone: { type: DataTypes.STRING(30), allowNull: false, unique: true },
      passwordHash: { type: DataTypes.STRING(255), allowNull: true },

      secondaryPhone: { type: DataTypes.STRING(30), allowNull: true },
      email: { type: DataTypes.STRING(120), allowNull: true },
      avatarUrl: { type: DataTypes.STRING(255), allowNull: true },

      area: { type: DataTypes.STRING(120), allowNull: true },
      address: { type: DataTypes.STRING(255), allowNull: true },
      lat: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
      lng: { type: DataTypes.DECIMAL(10, 7), allowNull: true },

      ratingAvg: { type: DataTypes.FLOAT, allowNull: false, defaultValue: 0 },
      ratingCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    },
    {
      tableName: "clients",
      timestamps: true,
      indexes: [{ fields: ["area"] }, { fields: ["email"] }],
    }
  );
};
