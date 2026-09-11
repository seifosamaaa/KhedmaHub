/**
 * Models index:
 * - exports sequelize
 * - defines all models
 * - sets associations
 */
const { sequelize } = require("../config/db");

const Client = require("./Client")(sequelize);
const ClientAddress = require("./ClientAddress")(sequelize);
const ClientFavorite = require("./ClientFavorite")(sequelize);
const ClientReview = require("./ClientReview")(sequelize);
const Provider = require("./Provider")(sequelize);
const ProviderDocument = require("./ProviderDocument")(sequelize);
const CraftCategory = require("./CraftCategory")(sequelize);
const ServiceCategory = require("./ServiceCategory")(sequelize);
const PublicService = require("./PublicService")(sequelize);
const ServiceRequest = require("./ServiceRequest")(sequelize);
const ProviderReview = require("./ProviderReview")(sequelize);
const Admin = require("./Admin")(sequelize);
const Notification = require("./Notification")(sequelize);

/** Associations */

// Craft categories -> providers
CraftCategory.hasMany(Provider, { foreignKey: "craftCategoryId" });
Provider.belongsTo(CraftCategory, { foreignKey: "craftCategoryId" });

// Provider docs
Provider.hasOne(ProviderDocument, { foreignKey: "providerId" });
ProviderDocument.belongsTo(Provider, { foreignKey: "providerId" });

// Service categories -> public services (restaurants/pharmacies/supermarkets)
ServiceCategory.hasMany(PublicService, { foreignKey: "categoryId" });
PublicService.belongsTo(ServiceCategory, { foreignKey: "categoryId" });

// Requests: client -> provider
Client.hasMany(ServiceRequest, { foreignKey: "clientId" });
Provider.hasMany(ServiceRequest, { foreignKey: "providerId" });
ServiceRequest.belongsTo(Client, { foreignKey: "clientId" });
ServiceRequest.belongsTo(Provider, { foreignKey: "providerId" });

// Provider reviews
Provider.hasMany(ProviderReview, { foreignKey: "providerId" });
Client.hasMany(ProviderReview, { foreignKey: "clientId" });
ServiceRequest.hasOne(ProviderReview, { foreignKey: "requestId" });
ProviderReview.belongsTo(Provider, { foreignKey: "providerId" });
ProviderReview.belongsTo(Client, { foreignKey: "clientId" });
ProviderReview.belongsTo(ServiceRequest, { foreignKey: "requestId" });

// Client reviews (by providers)
Client.hasMany(ClientReview, { foreignKey: "clientId" });
Provider.hasMany(ClientReview, { foreignKey: "providerId" });
ServiceRequest.hasOne(ClientReview, { foreignKey: "requestId" });
ClientReview.belongsTo(Client, { foreignKey: "clientId" });
ClientReview.belongsTo(Provider, { foreignKey: "providerId" });
ClientReview.belongsTo(ServiceRequest, { foreignKey: "requestId" });

// Client addresses
Client.hasMany(ClientAddress, { foreignKey: "clientId" });
ClientAddress.belongsTo(Client, { foreignKey: "clientId" });

// Client favorites
Client.hasMany(ClientFavorite, { foreignKey: "clientId" });
ClientFavorite.belongsTo(Client, { foreignKey: "clientId" });

module.exports = {
  sequelize,
  Client,
  ClientAddress,
  ClientFavorite,
  ClientReview,
  Provider,
  ProviderDocument,
  CraftCategory,
  ServiceCategory,
  PublicService,
  ServiceRequest,
  ProviderReview,
  Notification,
  Admin,
};
