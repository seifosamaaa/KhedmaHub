// models/providerDocument.js 
const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  /**
   * ProviderDocument:
   * - stores uploaded id card front/back as URLs/paths (upload handling later)
   * - reviewed by dashboard
   */
  return sequelize.define(
    "ProviderDocument",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      providerId: { type: DataTypes.INTEGER, allowNull: false, unique: true },

      idFrontUrl: { type: DataTypes.STRING(500), allowNull: false },
      idBackUrl: { type: DataTypes.STRING(500), allowNull: false },

      reviewStatus: {
        type: DataTypes.ENUM("pending", "approved", "rejected"),
        allowNull: false,
        defaultValue: "pending",
      },
      reviewNote: { type: DataTypes.STRING(255), allowNull: true },
      reviewedAt: { type: DataTypes.DATE, allowNull: true },
    },
    { tableName: "provider_documents", timestamps: true }
  );
};
