//  models/provider.js
const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  /**
   * Provider (الصنايعي):
   * - registers/login
   * - has craftCategory
   * - status pending until dashboard approves
   */
  return sequelize.define(
    "Provider",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      name: { type: DataTypes.STRING(120), allowNull: false },
      phone: { type: DataTypes.STRING(30), allowNull: false, unique: true },
      passwordHash: { type: DataTypes.STRING(255), allowNull: false },

      craftCategoryId: { type: DataTypes.INTEGER, allowNull: false },

      area: { type: DataTypes.STRING(120), allowNull: true },
      address: { type: DataTypes.STRING(255), allowNull: true },
      lat: { type: DataTypes.DECIMAL(10, 7), allowNull: true },
      lng: { type: DataTypes.DECIMAL(10, 7), allowNull: true },

      workFrom: { type: DataTypes.STRING(10), allowNull: true }, // "09:00"
      workTo: { type: DataTypes.STRING(10), allowNull: true },   // "17:00"

      ratingAvg: { type: DataTypes.FLOAT, allowNull: false, defaultValue: 0 },
      ratingCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },

      // Admin-managed display value only. Genuine provider_reviews aggregates
      // above are never modified by dashboard edits.
      adminRatingOverride: { type: DataTypes.DECIMAL(3, 2), allowNull: true },

      status: {
        type: DataTypes.ENUM("pending", "active", "rejected"),
        allowNull: false,
        defaultValue: "pending",
      },

      
      isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      isBlocked: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
blockedAt: { type: DataTypes.DATE, allowNull: true },
blockedReason: { type: DataTypes.STRING(255), allowNull: true },

    },
    {
      tableName: "providers",
      timestamps: true,
      indexes: [
        { fields: ["status"] },
        { fields: ["isBlocked"] },
        { fields: ["area"] },
        { fields: ["craftCategoryId", "status"] },
        { fields: ["ratingAvg"] },
      ],
    }
  );
};
