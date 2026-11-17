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
      // Dedicated public demo account flag (migration 2026-11-17).
      // Demo-only policy: managed session lifecycle, no password recovery.
      isDemo: {
        type: DataTypes.BOOLEAN, // maps to the `is_demo` TINYINT column
        allowNull: false,
        defaultValue: false,
        field: "is_demo",
      },
    },
    { tableName: "admins", timestamps: true }
  );
};

// This model represents the admin user for the dashboard.
