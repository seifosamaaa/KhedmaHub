const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  /**
   * ProviderReview:
   * - client rates provider per request
   */
  return sequelize.define(
    "ProviderReview",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      providerId: { type: DataTypes.INTEGER, allowNull: false },
      clientId: { type: DataTypes.INTEGER, allowNull: false },
      requestId: { type: DataTypes.INTEGER, allowNull: false, unique: true },
      rating: { type: DataTypes.INTEGER, allowNull: false }, // 1..5
      comment: { type: DataTypes.TEXT, allowNull: true },
    },
    { tableName: "provider_reviews", timestamps: true }
  );
};
