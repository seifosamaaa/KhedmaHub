const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  /**
   * Admin (Dashboard auth)
   */
  return sequelize.define(
    "Admin",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      email: { type: DataTypes.STRING(160), allowNull: false, unique: true },
      passwordHash: { type: DataTypes.STRING(255), allowNull: false },
       role: {
        type: DataTypes.ENUM("admin", "user"),
        allowNull: false,
        defaultValue: "admin",
      },
    },
    { tableName: "admins", timestamps: true }
  );
};

// This model represents the admin user for the dashboard.
