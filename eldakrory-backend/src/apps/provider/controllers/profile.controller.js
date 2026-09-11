const { Provider, CraftCategory } = require("../../../models");
const { Op } = require("sequelize");

function serialize(provider) {
  return {
    id: provider.id,
    name: provider.name,
    phone: provider.phone,
    area: provider.area,
    address: provider.address,
    workFrom: provider.workFrom,
    workTo: provider.workTo,
    ratingAvg: provider.ratingAvg,
    ratingCount: provider.ratingCount,
    craftCategoryId: provider.craftCategoryId,
    craftCategoryName: provider.CraftCategory?.name || "",
    status: provider.status,
    isActive: provider.isActive,
    isBlocked: provider.isBlocked,
  };
}

exports.getProfile = async (req, res) => {
  const providerId = req.auth.sub;

  const provider = await Provider.findByPk(providerId, {
    attributes: [
      "id",
      "name",
      "phone",
      "area",
      "address",
      "workFrom",
      "workTo",
      "ratingAvg",
      "ratingCount",
      "craftCategoryId",
      "status",
      "isActive",
      "isBlocked",
    ],
    include: [{ model: CraftCategory, attributes: ["id", "name"] }],
  });

  if (!provider) return res.status(404).json({ message: "Provider not found" });
  res.json({ item: serialize(provider) });
};

exports.updateProfile = async (req, res) => {
  const providerId = req.auth.sub;
  const provider = await Provider.findByPk(providerId, {
    include: [{ model: CraftCategory, attributes: ["id", "name"] }],
  });

  if (!provider) return res.status(404).json({ message: "Provider not found" });

  const { name, phone, area, address, workFrom, workTo } = req.body || {};

  if (phone && phone !== provider.phone) {
    const exists = await Provider.findOne({
      where: {
        phone: String(phone).trim(),
        id: { [Op.ne]: providerId },
      },
    });
    if (exists) return res.status(409).json({ message: "Phone already used" });
  }

  if (name !== undefined) provider.name = String(name || "").trim();
  if (phone !== undefined) provider.phone = String(phone || "").trim();
  if (area !== undefined) provider.area = area ? String(area).trim() : null;
  if (address !== undefined) provider.address = address ? String(address).trim() : null;
  if (workFrom !== undefined) provider.workFrom = workFrom ? String(workFrom).trim() : null;
  if (workTo !== undefined) provider.workTo = workTo ? String(workTo).trim() : null;

  await provider.save();

  const updated = await Provider.findByPk(providerId, {
    attributes: [
      "id",
      "name",
      "phone",
      "area",
      "address",
      "workFrom",
      "workTo",
      "ratingAvg",
      "ratingCount",
      "craftCategoryId",
      "status",
      "isActive",
      "isBlocked",
    ],
    include: [{ model: CraftCategory, attributes: ["id", "name"] }],
  });

  res.json({ item: serialize(updated) });
};
