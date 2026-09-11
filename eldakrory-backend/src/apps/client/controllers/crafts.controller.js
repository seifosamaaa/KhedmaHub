const { CraftCategory, Provider } = require("../../../models");

exports.listCategories = async (req, res) => {
  const items = await CraftCategory.findAll({ order: [["id", "ASC"]] });
  res.json({ items });
};

exports.listProviders = async (req, res) => {
  const { categoryId, area } = req.query;

  if (!categoryId) {
    return res.status(400).json({ message: "categoryId is required" });
  }

  const where = {
    craftCategoryId: Number(categoryId),
    status: "active",
    isActive: true,
    isBlocked: false,
  };

  if (area) where.area = String(area);

  // IMPORTANT: do NOT fetch phone here (phone appears only after accepted request)
  const items = await Provider.findAll({
    where,
    attributes: [
      "id",
      "name",
      "area",
      "address",
      "workFrom",
      "workTo",
      "ratingAvg",
      "ratingCount",
    ],
    include: [{ model: CraftCategory, attributes: ["id", "name", "basePrice"] }],
    order: [
      ["ratingAvg", "DESC"],
      ["ratingCount", "DESC"],
      ["id", "DESC"],
    ],
  });

  const safe = items.map((p) => {
    const item = p.toJSON();
    return {
      id: item.id,
      name: item.name,
      area: item.area,
      address: item.address,
      workFrom: item.workFrom,
      workTo: item.workTo,
      ratingAvg: item.ratingAvg,
      ratingCount: item.ratingCount,
      basePrice: item.CraftCategory?.basePrice ?? 0,
    };
  });

  res.json({ items: safe });
};
