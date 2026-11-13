const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  /**
   * Notification:
   * - userType: client | provider
   * - meta: JSON string for optional payload
   */
  return sequelize.define(
    "Notification",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      userType: { type: DataTypes.ENUM("client", "provider"), allowNull: false },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      title: { type: DataTypes.STRING(160), allowNull: false },
      body: { type: DataTypes.TEXT, allowNull: true },
      type: { type: DataTypes.STRING(80), allowNull: true },
      meta: { type: DataTypes.TEXT, allowNull: true },
      readAt: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: "notifications",
      timestamps: true,
      indexes: [
        { fields: ["userType", "userId"] },
        { fields: ["userType", "userId", "readAt"] },
      ],
    }
  );
};
