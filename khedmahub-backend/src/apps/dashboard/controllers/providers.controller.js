
const { Op } = require("sequelize");
const {
  Provider,
  CraftCategory,
  ProviderDocument,
  ServiceRequest,
  ProviderReview,
  ClientReview,
  sequelize,
} = require("../../../models");
const { hashPassword } = require("../../../utils/password");
const { slugify } = require("../../../utils/slugify");
const { validatePassword, passwordPolicyMessage } = require("../../../utils/passwordPolicy");

// =====================
// Helpers
// =====================
function toPositiveInt(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  if (!Number.isInteger(n)) return null;
  if (n <= 0) return null;
  return n;
}

function toInt(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return fallback;
  if (min != null && n < min) return fallback;
  if (max != null && n > max) return fallback;
  return n;
}

function toNonNegInt(value, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.floor(n));
}

function normalizeStatus(st) {
  if (!st) return null;
  const s = String(st).toLowerCase().trim();
  if (s === "pending" || s === "active" || s === "rejected") return s;
  return null;
}

// Never include passwordHash or identity documents in general provider responses.
function buildProviderIncludes() {
  return [
    {
      model: CraftCategory,
      attributes: ["id", "name", "slug", "basePrice"],
      required: false,
    },
  ];
}

function serializeProvider(provider) {
  if (!provider) return null;

  const item = provider.toJSON();
  delete item.passwordHash;
  delete item.ProviderDocument;

  return item;
}

// =====================
// Craft Categories (List)
// =====================
exports.listCraftCategories = async (req, res, next) => {
  try {
    const items = await CraftCategory.findAll({
      attributes: ["id", "name", "slug", "basePrice", "createdAt", "updatedAt"],
      order: [["name", "ASC"]],
    });

    return res.json({ items });
  } catch (err) {
    next(err);
  }
};

// =====================
// Craft Categories (Create)
// =====================
exports.createCraftCategory = async (req, res, next) => {
  try {
    const name = String(req.body?.name || "").trim();
    const slugRaw = String(req.body?.slug || "").trim();
    const basePrice = toNonNegInt(req.body?.basePrice, 0);

    if (!name) {
      return res.status(400).json({ message: "name is required" });
    }

    const slug = slugify(slugRaw || name);
    if (!slug) {
      return res.status(400).json({ message: "slug is invalid" });
    }

    const conflict = await CraftCategory.findOne({
      where: { [Op.or]: [{ name }, { slug }] },
    });

    if (conflict) {
      return res.status(409).json({
        message: "Craft category already exists",
      });
    }

    const item = await CraftCategory.create({ name, slug, basePrice });
    return res.status(201).json({ item });
  } catch (err) {
    next(err);
  }
};

// =====================
// Craft Categories (Update)
// =====================
exports.updateCraftCategory = async (req, res, next) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ message: "Invalid category id" });
    }

    const item = await CraftCategory.findByPk(id);
    if (!item) {
      return res.status(404).json({ message: "Craft not found" });
    }

    const nameRaw = req.body?.name;
    const slugRaw = req.body?.slug;
    const basePriceRaw = req.body?.basePrice;

    const hasName = nameRaw !== undefined;
    const hasSlug = slugRaw !== undefined;
    const hasBasePrice = basePriceRaw !== undefined;

    if (!hasName && !hasSlug && !hasBasePrice) {
      return res.status(400).json({ message: "No fields to update" });
    }

    const nextName = hasName ? String(nameRaw || "").trim() : item.name;
    if (!nextName) {
      return res.status(400).json({ message: "name is required" });
    }

    const nextSlug = slugify(
      (hasSlug ? String(slugRaw || "").trim() : "") || nextName
    );

    if (!nextSlug) {
      return res.status(400).json({ message: "slug is invalid" });
    }

    const nameConflict = await CraftCategory.findOne({
      where: { name: nextName, id: { [Op.ne]: id } },
    });

    if (nameConflict) {
      return res.status(409).json({
        message: "Another craft already has this name",
      });
    }

    const slugConflict = await CraftCategory.findOne({
      where: { slug: nextSlug, id: { [Op.ne]: id } },
    });

    if (slugConflict) {
      return res.status(409).json({
        message: "Another craft already has this slug",
      });
    }

    item.name = nextName;
    item.slug = nextSlug;

    if (hasBasePrice) {
      item.basePrice = toNonNegInt(basePriceRaw, item.basePrice);
    }

    await item.save();
    return res.json({ item });
  } catch (err) {
    next(err);
  }
};

// =====================
// Craft Categories (Delete)
// =====================
exports.deleteCraftCategory = async (req, res, next) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({ message: "Invalid category id" });
    }

    const item = await CraftCategory.findByPk(id);
    if (!item) {
      return res.status(404).json({ message: "Craft not found" });
    }

    const count = await Provider.count({
      where: { craftCategoryId: id },
    });

    if (count > 0) {
      return res.status(409).json({
        message: "Cannot delete craft with existing providers.",
      });
    }

    await item.destroy();
    return res.json({ ok: true });
  } catch (err) {
    next(err);
  }
};

// =====================
// Providers (List)
// =====================
exports.listProviders = async (req, res, next) => {
  try {
    const status = normalizeStatus(req.query.status);
    const craftCategoryId = toPositiveInt(req.query.craftCategoryId);
    const q = String(req.query.q || "").trim();

    // Optional blocked filter. The string "false" must not be treated as truthy.
    let isBlocked;
    if (req.query.isBlocked != null) {
      const raw = String(req.query.isBlocked).toLowerCase().trim();
      if (raw === "true") isBlocked = true;
      else if (raw === "false") isBlocked = false;
      else {
        return res.status(400).json({ message: "Invalid isBlocked filter" });
      }
    }

    const page = toInt(req.query.page, 1, 1, 1000000);
    const limit = toInt(req.query.limit, 200, 1, 1000);
    const offset = (page - 1) * limit;

    const where = {};

    if (status) where.status = status;
    if (craftCategoryId) where.craftCategoryId = craftCategoryId;
    if (isBlocked !== undefined) where.isBlocked = isBlocked;

    if (q) {
      where[Op.or] = [
        { name: { [Op.like]: `%${q}%` } },
        { phone: { [Op.like]: `%${q}%` } },
        { area: { [Op.like]: `%${q}%` } },
        { address: { [Op.like]: `%${q}%` } },
      ];
    }

    const { rows, count } = await Provider.findAndCountAll({
      attributes: { exclude: ["passwordHash"] },
      include: buildProviderIncludes(),
      where,
      order: [["createdAt", "DESC"]],
      limit,
      offset,
      distinct: true,
    });

    return res.json({
      items: rows.map(serializeProvider),
      pagination: {
        page,
        limit,
        totalItems: count,
        totalPages: Math.max(1, Math.ceil(count / limit)),
      },
    });
  } catch (err) {
    next(err);
  }
};

// =====================
// Providers (Create)
// =====================
exports.createProvider = async (req, res, next) => {
  try {
    const name = String(req.body?.name || "").trim();
    const phone = String(req.body?.phone || "").trim();
    const password = String(req.body?.password || "");

    const craftCategoryId = toPositiveInt(req.body?.craftCategoryId);

    if (!name) {
      return res.status(400).json({ message: "name is required" });
    }

    if (!phone) {
      return res.status(400).json({ message: "phone is required" });
    }

    if (!password.trim()) {
      return res.status(400).json({ message: "password is required" });
    }

    const policy = validatePassword(password);
    if (!policy.ok) {
      return res.status(400).json({ message: passwordPolicyMessage(policy.errors) });
    }

    if (!craftCategoryId) {
      return res.status(400).json({
        message: "craftCategoryId is required",
      });
    }

    const craft = await CraftCategory.findByPk(craftCategoryId);
    if (!craft) {
      return res.status(404).json({
        message: "Craft category not found",
      });
    }

    const existsPhone = await Provider.findOne({ where: { phone } });
    if (existsPhone) {
      return res.status(409).json({
        message: "Phone already exists",
      });
    }

    const passwordHash = await hashPassword(password);

    const item = await Provider.create({
      name,
      phone,
      passwordHash,
      craftCategoryId,
      area: req.body?.area || null,
      address: req.body?.address || null,
      lat: req.body?.lat ?? null,
      lng: req.body?.lng ?? null,
      workFrom: req.body?.workFrom || null,
      workTo: req.body?.workTo || null,
      status: "pending",
      isActive: false,
      isBlocked: false,
      blockedAt: null,
      blockedReason: null,
    });

    return res.status(201).json({
      item: serializeProvider(item),
    });
  } catch (err) {
    next(err);
  }
};

// =====================
// Get Provider
// =====================
exports.getProvider = async (req, res, next) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({
        message: "Invalid provider id.",
      });
    }

    const provider = await Provider.findByPk(id, {
      attributes: { exclude: ["passwordHash"] },
      include: buildProviderIncludes(),
    });

    if (!provider) {
      return res.status(404).json({
        message: "Provider not found.",
      });
    }

    // Keep the response shape expected by the Angular service.
    return res.json({
      item: serializeProvider(provider),
    });
  } catch (err) {
    next(err);
  }
};

// =====================
// Provider Document
// =====================
exports.getProviderDocument = async (req, res, next) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({
        message: "Invalid provider id.",
      });
    }

    const document = await ProviderDocument.findOne({
      where: { providerId: id },
      attributes: [
        "id",
        "providerId",
        "idFrontUrl",
        "idBackUrl",
        "reviewStatus",
        "reviewNote",
        "reviewedAt",
        "createdAt",
        "updatedAt",
      ],
    });

    return res.json({ document: document || null });
  } catch (err) {
    next(err);
  }
};

// =====================
// Actions
// =====================
exports.approveProvider = async (req, res, next) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({
        message: "Invalid provider id.",
      });
    }

    await sequelize.transaction(async (t) => {
      const p = await Provider.findByPk(id, { transaction: t });

      if (!p) {
        throw Object.assign(new Error("Provider not found"), {
          statusCode: 404,
        });
      }

      p.status = "active";
      p.isActive = true;
      await p.save({ transaction: t });
    });

    return res.json({ ok: true });
  } catch (err) {
    if (err.statusCode === 404) {
      return res.status(404).json({
        message: "Provider not found.",
      });
    }
    next(err);
  }
};

exports.rejectProvider = async (req, res, next) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({
        message: "Invalid provider id.",
      });
    }

    await sequelize.transaction(async (t) => {
      const p = await Provider.findByPk(id, { transaction: t });

      if (!p) {
        throw Object.assign(new Error("Provider not found"), {
          statusCode: 404,
        });
      }

      p.status = "rejected";
      p.isActive = false;
      await p.save({ transaction: t });
    });

    return res.json({ ok: true });
  } catch (err) {
    if (err.statusCode === 404) {
      return res.status(404).json({
        message: "Provider not found.",
      });
    }
    next(err);
  }
};

exports.blockProvider = async (req, res, next) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({
        message: "Invalid provider id.",
      });
    }

    const reason =
      String(req.body?.reason || "").trim() || "Blocked by dashboard";

    await sequelize.transaction(async (t) => {
      const p = await Provider.findByPk(id, { transaction: t });

      if (!p) {
        throw Object.assign(new Error("Provider not found"), {
          statusCode: 404,
        });
      }

      p.isBlocked = true;
      p.blockedAt = new Date();
      p.blockedReason = reason;
      await p.save({ transaction: t });
    });

    return res.json({ ok: true });
  } catch (err) {
    if (err.statusCode === 404) {
      return res.status(404).json({
        message: "Provider not found.",
      });
    }
    next(err);
  }
};

exports.unblockProvider = async (req, res, next) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({
        message: "Invalid provider id.",
      });
    }

    await sequelize.transaction(async (t) => {
      const p = await Provider.findByPk(id, { transaction: t });

      if (!p) {
        throw Object.assign(new Error("Provider not found"), {
          statusCode: 404,
        });
      }

      p.isBlocked = false;
      p.blockedAt = null;
      p.blockedReason = null;
      await p.save({ transaction: t });
    });

    return res.json({ ok: true });
  } catch (err) {
    if (err.statusCode === 404) {
      return res.status(404).json({
        message: "Provider not found.",
      });
    }
    next(err);
  }
};

// =====================
// Providers (Delete) — admin-only. History protection: a provider with
// service requests cannot be deleted (also enforced by the DB once
// migrations/2026-11-11-fk-delete-policy.sql is applied).
// =====================
exports.deleteProvider = async (req, res, next) => {
  try {
    const id = toPositiveInt(req.params.id);
    if (!id) {
      return res.status(400).json({
        message: "Invalid provider id.",
      });
    }

    const provider = await Provider.findByPk(id);
    if (!provider) {
      return res.status(404).json({
        message: "Provider not found.",
      });
    }

    const requestCount = await ServiceRequest.count({
      where: { providerId: id },
    });

    if (requestCount > 0) {
      return res.status(409).json({
        message:
          "Cannot delete provider with existing service requests. Delete or reassign their requests first.",
        requestCount,
      });
    }

    // Reviews are historical records (the FK migration will enforce this at DB
    // level with ON DELETE RESTRICT) — refuse here with a clear message first.
    const reviewCount = await Promise.all([
      ProviderReview.count({ where: { providerId: id } }),
      ClientReview.count({ where: { providerId: id } }),
    ]).then(([a, b]) => a + b);

    if (reviewCount > 0) {
      return res.status(409).json({
        message: "Cannot delete provider with existing reviews.",
        reviewCount,
      });
    }

    await provider.destroy();
    return res.json({ ok: true });
  } catch (err) {
    next(err);
  }
};
