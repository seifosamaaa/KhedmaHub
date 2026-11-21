const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  /**
   * ServiceRequest (طلب الصنايعي):
   * - created by client
   * - pending -> accepted (then contacts can be shown)
   */
  return sequelize.define(
    "ServiceRequest",
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },

      // Stable, backend-generated business reference. It is derived from the
      // immutable primary key after insert and is never accepted from clients.
      orderNumber: { type: DataTypes.STRING(32), allowNull: true },

      clientId: { type: DataTypes.INTEGER, allowNull: false },
      providerId: { type: DataTypes.INTEGER, allowNull: false },

      note: { type: DataTypes.TEXT, allowNull: true },

      status: {
        type: DataTypes.ENUM(
          "pending",
          "accepted",
          "rejected",
          "awaiting_client_confirmation",
          "completed",
          "cancelled",
        ),
        allowNull: false,
        defaultValue: "pending",
      },

      price: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      priceOfferStatus: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: "none",
      },
      priceOfferAt: { type: DataTypes.DATE, allowNull: true },
      priceOfferRespondedAt: { type: DataTypes.DATE, allowNull: true },

      acceptedAt: { type: DataTypes.DATE, allowNull: true },
      rejectedAt: { type: DataTypes.DATE, allowNull: true },
      cancelledAt: { type: DataTypes.DATE, allowNull: true },
      providerCompletedAt: { type: DataTypes.DATE, allowNull: true },
      clientConfirmedAt: { type: DataTypes.DATE, allowNull: true },
      completedAt: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: "service_requests",
      timestamps: true,
      indexes: [
        {
          name: "service_requests_order_number_unique",
          unique: true,
          fields: ["orderNumber"],
        },
        { fields: ["status"] },
        { fields: ["clientId", "status"] },
        { fields: ["providerId", "status"] },
        { fields: ["createdAt"] },
      ],
    },
  );
};
