// catalog.controller.js
const { Op } = require("sequelize");
const {
  CraftCategory,
  Provider,
  ServiceCategory,
  PublicService,
  sequelize,
} = require("../../../models");
const { slugify } = require("../../../utils/slugify");

/** Strict positive integer for path/query params — NaN/floats must not reach the DB. */
function toId(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function requiredText(value, max, label) {
  const text = String(value ?? "").trim();
  if (!text || text.length > max) {
    return { ok: false, message: `${label} is invalid` };
  }
  return { ok: true, value: text };
}

function optionalText(value, max, label) {
  if (value === undefined || value === null) return { ok: true, value: null };
  const text = String(value).trim();
  if (text.length > max) return { ok: false, message: `${label} is invalid` };
  return { ok: true, value: text || null };
}

function optionalCoordinate(value, min, max, label) {
  if (value === undefined || value === null || value === "") return { ok: true, value: null };
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) {
    return { ok: false, message: `${label} is invalid` };
  }
  return { ok: true, value: n };
}

function optionalTime(value, label) {
  if (value === undefined || value === null || value === "") return { ok: true, value: null };
  const text = String(value).trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(text)) {
    return { ok: false, message: `${label} must use HH:MM` };
  }
  return { ok: true, value: text };
}

function quoteIdentifier(value) {
  return "`" + String(value).replace(/`/g, "``") + "`";
}

/**
 * Find every column that can point at a public service: explicit FKs plus
 * conventional dependency columns. Used only to refuse deletion; never to
 * delete dependent rows. A query failure is intentionally not swallowed — the
 * controller will return 500 and leave the service intact.
 */
async function findPublicServiceDependencyColumns() {
  const [fkRows] = await sequelize.query(
    "SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName " +
      "FROM information_schema.KEY_COLUMN_USAGE " +
      "WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME = 'public_services'"
  );

  const [columnRows] = await sequelize.query(
    "SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName " +
      "FROM information_schema.COLUMNS " +
      "WHERE TABLE_SCHEMA = DATABASE() " +
      "AND TABLE_NAME <> 'public_services' " +
      "AND COLUMN_NAME IN ('publicServiceId', 'public_service_id', 'serviceId')"
  );

  const unique = new Map();
  for (const row of [...fkRows, ...columnRows]) {
    if (!row?.tableName || !row?.columnName) continue;
    unique.set(`${row.tableName}.${row.columnName}`, {
      table: row.tableName,
      column: row.columnName,
    });
  }
  return Array.from(unique.values());
}

async function countPublicServiceDependencies(id) {
  const columns = await findPublicServiceDependencyColumns();
  const counts = {};

  for (const { table, column } of columns) {
    const [rows] = await sequelize.query(
      `SELECT COUNT(*) AS n FROM ${quoteIdentifier(table)} WHERE ${quoteIdentifier(column)} = ?`,
      { replacements: [id] }
    );
    const n = Number(rows?.[0]?.n || 0);
    if (n > 0) counts[`${table}.${column}`] = n;
  }

  return counts;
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
  const body = req.body || {};
  const categoryIdNum = toId(body.categoryId);
  const name = requiredText(body.name, 160, "name");

  if (!categoryIdNum || !name.ok) {
    return res.status(400).json({ message: "categoryId and a valid name are required" });
  }

  const category = await ServiceCategory.findByPk(categoryIdNum, { attributes: ["id"] });
  if (!category) return res.status(404).json({ message: "Service category not found" });

  // Explicit allowlist with the same rules as updatePublicService.
  const phone = optionalText(body.phone, 30, "phone");
  const area = optionalText(body.area, 120, "area");
  const address = optionalText(body.address, 255, "address");
  const menuUrl = optionalText(body.menuUrl, 255, "menuUrl");
  const lat = optionalCoordinate(body.lat, -90, 90, "lat");
  const lng = optionalCoordinate(body.lng, -180, 180, "lng");
  const openFrom = optionalTime(body.openFrom, "openFrom");
  const openTo = optionalTime(body.openTo, "openTo");

  for (const parsed of [phone, area, address, menuUrl, lat, lng, openFrom, openTo]) {
    if (!parsed.ok) return res.status(400).json({ message: parsed.message });
  }
  if (openFrom.value && openTo.value && String(openFrom.value) > String(openTo.value)) {
    return res.status(400).json({ message: "openFrom must be before openTo" });
  }

  const item = await PublicService.create({
    categoryId: categoryIdNum,
    name: name.value,
    phone: phone.value,
    area: area.value,
    address: address.value,
    lat: lat.value,
    lng: lng.value,
    openFrom: openFrom.value,
    openTo: openTo.value,
    menuUrl: menuUrl.value,
  });

  res.status(201).json({ item });
};

exports.updatePublicService = async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid service id" });
  const item = await PublicService.findByPk(id);
  if (!item) return res.status(404).json({ message: "Service not found" });

  const body = req.body || {};
  const allowed = [
    "categoryId",
    "name",
    "phone",
    "area",
    "address",
    "lat",
    "lng",
    "openFrom",
    "openTo",
    "menuUrl",
  ];
  const supplied = allowed.filter((field) => Object.prototype.hasOwnProperty.call(body, field));
  if (supplied.length === 0) {
    return res.status(400).json({ message: "No fields to update" });
  }

  const patch = {};

  if (supplied.includes("categoryId")) {
    const categoryId = toId(body.categoryId);
    if (!categoryId) {
      return res.status(400).json({ message: "categoryId must be a positive integer" });
    }
    const category = await ServiceCategory.findByPk(categoryId, { attributes: ["id"] });
    if (!category) return res.status(404).json({ message: "Service category not found" });
    patch.categoryId = categoryId;
  }

  if (supplied.includes("name")) {
    const parsed = requiredText(body.name, 160, "name");
    if (!parsed.ok) return res.status(400).json({ message: parsed.message });
    patch.name = parsed.value;
  }

  for (const [field, max] of [
    ["phone", 30],
    ["area", 120],
    ["address", 255],
    ["menuUrl", 255],
  ]) {
    if (!supplied.includes(field)) continue;
    const parsed = optionalText(body[field], max, field);
    if (!parsed.ok) return res.status(400).json({ message: parsed.message });
    patch[field] = parsed.value;
  }

  for (const [field, min, max] of [
    ["lat", -90, 90],
    ["lng", -180, 180],
  ]) {
    if (!supplied.includes(field)) continue;
    const parsed = optionalCoordinate(body[field], min, max, field);
    if (!parsed.ok) return res.status(400).json({ message: parsed.message });
    patch[field] = parsed.value;
  }

  for (const field of ["openFrom", "openTo"]) {
    if (!supplied.includes(field)) continue;
    const parsed = optionalTime(body[field], field);
    if (!parsed.ok) return res.status(400).json({ message: parsed.message });
    patch[field] = parsed.value;
  }

  if (patch.openFrom && patch.openTo && String(patch.openFrom) > String(patch.openTo)) {
    return res.status(400).json({ message: "openFrom must be before openTo" });
  }

  await item.update(patch);
  res.json({ item });
};

exports.deletePublicService = async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid service id" });
  const item = await PublicService.findByPk(id);
  if (!item) return res.status(404).json({ message: "Service not found" });

  // Historical/business rows are never cascade-deleted. If any schema object
  // points at this service, refuse with 409 instead of removing it.
  const dependencies = await countPublicServiceDependencies(id);
  const dependencyCount = Object.values(dependencies).reduce(
    (sum, n) => sum + Number(n || 0),
    0
  );
  if (dependencyCount > 0) {
    return res.status(409).json({
      message:
        "Cannot delete service with existing dependent records. Remove or reassign them first.",
      dependencies,
      dependencyCount,
    });
  }

  await item.destroy();
  res.json({ message: "Deleted" });
};
