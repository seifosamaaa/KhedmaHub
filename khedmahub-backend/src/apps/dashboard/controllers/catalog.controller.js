// catalog.controller.js
const { Op } = require("sequelize");
const { CraftCategory, Provider, ServiceCategory, PublicService } = require("../../../models");
const { slugify } = require("../../../utils/slugify");

/** Strict positive integer for path/query params — NaN/floats must not reach the DB. */
function toId(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// List
exports.listCraftCategories = async (req, res) => {
  const items = await CraftCategory.findAll({ order: [["id", "ASC"]] });
  res.json({ items });
};

// Create
exports.createCraftCategory = async (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ message: "name is required" });

  const slug = slugify(name);

  const exists = await CraftCategory.findOne({ where: { slug } });
  if (exists) return res.status(409).json({ message: "Craft already exists" });

  const item = await CraftCategory.create({ name, slug });
  res.status(201).json({ item });
};

// Update
exports.updateCraftCategory = async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid category id" });
  const { name } = req.body;

  const item = await CraftCategory.findByPk(id);
  if (!item) return res.status(404).json({ message: "Craft not found" });

  if (!name) return res.status(400).json({ message: "name is required" });

  const newSlug = slugify(name);

  const conflict = await CraftCategory.findOne({
    where: { slug: newSlug, id: { [Op.ne]: id } },
  });
  if (conflict) return res.status(409).json({ message: "Another craft already has this name" });

  item.name = name;
  item.slug = newSlug;
  await item.save();

  res.json({ item });
};

// Delete (protect if providers exist)
exports.deleteCraftCategory = async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid category id" });

  const item = await CraftCategory.findByPk(id);
  if (!item) return res.status(404).json({ message: "Craft not found" });

  const count = await Provider.count({ where: { craftCategoryId: id } });
  if (count > 0) {
    return res.status(409).json({ message: "Cannot delete craft with existing providers." });
  }

  await item.destroy();
  res.json({ message: "Deleted" });
};



/** ---------------------------
 * ServiceCategory CRUD
 * --------------------------*/
exports.listServiceCategories = async (req, res) => {
  const items = await ServiceCategory.findAll({ order: [["id", "ASC"]] });
  res.json({ items });
};

exports.createServiceCategory = async (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ message: "name is required" });

  const slug = slugify(name);

  const exists = await ServiceCategory.findOne({ where: { slug } });
  if (exists) return res.status(409).json({ message: "Category already exists" });

  const item = await ServiceCategory.create({ name, slug });
  res.status(201).json({ item });
};

exports.updateServiceCategory = async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid category id" });
  const { name } = req.body;

  const item = await ServiceCategory.findByPk(id);
  if (!item) return res.status(404).json({ message: "Category not found" });

  if (!name) return res.status(400).json({ message: "name is required" });

  const newSlug = slugify(name);

  const conflict = await ServiceCategory.findOne({
    where: { slug: newSlug, id: { [Op.ne]: id } },
  });
  if (conflict) return res.status(409).json({ message: "Another category already has this name" });

  item.name = name;
  item.slug = newSlug;
  await item.save();

  res.json({ item });
};

exports.deleteServiceCategory = async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid category id" });

  const item = await ServiceCategory.findByPk(id);
  if (!item) return res.status(404).json({ message: "Category not found" });

  const count = await PublicService.count({ where: { categoryId: id } });
  if (count > 0) {
    return res.status(409).json({ message: "Cannot delete category with existing services. Delete services first." });
  }

  await item.destroy();
  res.json({ message: "Deleted" });
};

/** ---------------------------
 * PublicService CRUD
 * --------------------------*/
exports.listPublicServices = async (req, res) => {
  const { categoryId, search, area } = req.query;

  const where = {};
  if (categoryId) {
    const catId = toId(categoryId);
    if (!catId) return res.status(400).json({ message: "categoryId must be a positive integer" });
    where.categoryId = catId;
  }
  if (area) where.area = String(area);
  if (search) where.name = { [Op.like]: `%${String(search)}%` };

  const items = await PublicService.findAll({
    where,
    order: [["id", "DESC"]],
  });

  res.json({ items });
};

exports.createPublicService = async (req, res) => {
  const { categoryId, name, phone, area, address, lat, lng, openFrom, openTo, menuUrl } = req.body;

  if (!categoryId || !name) {
    return res.status(400).json({ message: "categoryId and name are required" });
  }

  const categoryIdNum = toId(categoryId);
  if (!categoryIdNum) {
    return res.status(400).json({ message: "categoryId must be a positive integer" });
  }

  const item = await PublicService.create({
    categoryId: categoryIdNum,
    name,
    phone: phone || null,
    area: area || null,
    address: address || null,
    lat: lat ?? null,
    lng: lng ?? null,
    openFrom: openFrom || null,
    openTo: openTo || null,
    menuUrl: menuUrl || null,
  });

  res.status(201).json({ item });
};

exports.updatePublicService = async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid service id" });
  const item = await PublicService.findByPk(id);
  if (!item) return res.status(404).json({ message: "Service not found" });

  const { categoryId, name, phone, area, address, lat, lng, openFrom, openTo, menuUrl } = req.body;

  if (categoryId !== undefined) {
    const categoryIdNum = toId(categoryId);
    if (!categoryIdNum) return res.status(400).json({ message: "categoryId must be a positive integer" });
    item.categoryId = categoryIdNum;
  }
  if (name !== undefined) item.name = name;
  if (phone !== undefined) item.phone = phone || null;
  if (area !== undefined) item.area = area || null;
  if (address !== undefined) item.address = address || null;
  if (lat !== undefined) item.lat = lat ?? null;
  if (lng !== undefined) item.lng = lng ?? null;
  if (openFrom !== undefined) item.openFrom = openFrom || null;
  if (openTo !== undefined) item.openTo = openTo || null;
  if (menuUrl !== undefined) item.menuUrl = menuUrl || null;

  await item.save();
  res.json({ item });
};

exports.deletePublicService = async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid service id" });
  const item = await PublicService.findByPk(id);
  if (!item) return res.status(404).json({ message: "Service not found" });

  await item.destroy();
  res.json({ message: "Deleted" });
};
