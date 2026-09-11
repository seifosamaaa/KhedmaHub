const { Client, ClientAddress, ServiceRequest, sequelize } = require("../../../models");

function serializeAddress(a) {
  return {
    id: a.id,
    label: a.label,
    fullAddress: a.fullAddress,
    city: a.city,
    phone: a.phone,
    isDefault: a.isDefault,
  };
}

async function buildProfile(clientId) {
  const client = await Client.findByPk(clientId, {
    attributes: [
      "id",
      "name",
      "phone",
      "secondaryPhone",
      "email",
      "avatarUrl",
      "ratingAvg",
      "ratingCount",
      "createdAt",
    ],
  });

  if (!client) return null;

  const addresses = await ClientAddress.findAll({
    where: { clientId },
    order: [
      ["isDefault", "DESC"],
      ["id", "DESC"],
    ],
  });

  const counts = await ServiceRequest.findAll({
    where: { clientId },
    attributes: ["status", [sequelize.fn("COUNT", sequelize.col("id")), "count"]],
    group: ["status"],
    raw: true,
  });

  let pending = 0;
  let accepted = 0;
  let rejected = 0;
  let cancelled = 0;
  let completed = 0;
  let awaiting = 0;

  for (const row of counts) {
    const status = String(row.status || "").toLowerCase();
    const count = Number(row.count || 0);
    if (status === "pending") pending = count;
    else if (status === "accepted") accepted = count;
    else if (status === "rejected") rejected = count;
    else if (status === "cancelled") cancelled = count;
    else if (status === "awaiting_client_confirmation") awaiting = count;
    else if (status === "completed") completed = count;
  }

  return {
    id: client.id,
    fullName: client.name,
    phone: client.phone,
    secondaryPhone: client.secondaryPhone || null,
    email: client.email || null,
    avatarUrl: client.avatarUrl || null,
    rating: Number(client.ratingAvg || 0),
    totalReviews: Number(client.ratingCount || 0),
    completedOrders: completed,
    activeOrders: pending + accepted + awaiting,
    cancelledOrders: rejected + cancelled,
    memberSince: client.createdAt,
    addresses: addresses.map(serializeAddress),
  };
}

exports.getProfile = async (req, res) => {
  const clientId = req.auth.sub;
  const profile = await buildProfile(clientId);
  if (!profile) return res.status(404).json({ message: "Client not found" });
  res.json(profile);
};

exports.updateProfile = async (req, res) => {
  const clientId = req.auth.sub;
  const client = await Client.findByPk(clientId);
  if (!client) return res.status(404).json({ message: "Client not found" });

  const { fullName, phone, secondaryPhone, email, avatarUrl } = req.body || {};

  if (phone && phone !== client.phone) {
    const exists = await Client.findOne({ where: { phone } });
    if (exists) return res.status(409).json({ message: "Phone already used" });
  }

  if (fullName !== undefined) client.name = String(fullName || "").trim();
  if (phone !== undefined) client.phone = String(phone || "").trim();
  if (secondaryPhone !== undefined) client.secondaryPhone = secondaryPhone ? String(secondaryPhone).trim() : null;
  if (email !== undefined) client.email = email ? String(email).trim() : null;
  if (avatarUrl !== undefined) client.avatarUrl = avatarUrl ? String(avatarUrl).trim() : null;

  await client.save();

  const profile = await buildProfile(clientId);
  res.json(profile);
};
