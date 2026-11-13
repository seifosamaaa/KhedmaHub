const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  /**
   * ClientFavorite:
   * - stores pinned providers/categories per client
   */
  return sequelize.define(
    "ClientFavorite",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      clientId: { type: DataTypes.INTEGER, allowNull: false },
      kind: {
        type: DataTypes.ENUM("provider", "category"),
        allowNull: false,
      },
      targetId: { type: DataTypes.INTEGER, allowNull: false },
    },
    {
      tableName: "client_favorites",
      timestamps: true,
      indexes: [
        // Prevents duplicate favorites under races and speeds up lookups.
        { unique: true, fields: ["clientId", "kind", "targetId"] },
      ],
    }
  );
};
