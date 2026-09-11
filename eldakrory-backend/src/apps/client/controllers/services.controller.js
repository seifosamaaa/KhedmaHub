const { ServiceCategory, PublicService } = require("../../../models");
const { Op } = require("sequelize");

exports.listCategories = async (req, res) => {
  const items = await ServiceCategory.findAll({ order: [["id", "ASC"]] });
  res.json({ items });
};

exports.listServices = async (req, res) => {
  const { categoryId, area, search } = req.query;

  if (!categoryId) return res.status(400).json({ message: "categoryId is required" });

  const where = { categoryId: Number(categoryId) };
  if (area) where.area = String(area);
  if (search) where.name = { [Op.like]: `%${String(search)}%` };

  const items = await PublicService.findAll({
    where,
    attributes: [
      "id",
      "name",
      "phone",
      "area",
      "address",
      "lat",
      "lng",
      "openFrom",
      "openTo",
      "menuUrl",
      "ratingAvg",
      "ratingCount",
    ],
  });

  res.json({ items });
};
