const { Op, Sequelize } = require("sequelize");
const {
  ServiceRequest,
  Client,
  Provider,
  CraftCategory,
} = require("../../../models");

/**
 * Explicit request attributes
 * (بنرجّع اللي الـ dashboard محتاجه فقط)
 */
const REQUEST_ATTRS = [
  "id",
  "clientId",
  "providerId",
  "note",
  "status",
  "createdAt",
  "updatedAt",
  "acceptedAt",
  "rejectedAt",
];

/**
 * Dashboard allowed statuses (زي الـ frontend الحالي)
 */
const DASHBOARD_STATUSES = new Set(["pending", "accepted", "rejected"]);

function toInt(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function toStr(v) {
  return String(v ?? "").trim();
}

function isAllowedStatus(s) {
  return DASHBOARD_STATUSES.has(String(s));
}

async function loadFullItem(id) {
  return ServiceRequest.findByPk(id, {
    attributes: REQUEST_ATTRS,
    include: [
      { model: Client, attributes: ["id", "name", "phone", "area", "address"] },
      {
        model: Provider,
        attributes: ["id", "name", "phone", "area", "address", "craftCategoryId"],
        include: [{ model: CraftCategory, attributes: ["id", "name", "slug"] }],
      },
    ],
  });
}

/**
 * GET /api/dashboard/requests
 * Filters:
 * - status: pending|accepted|rejected
 * - clientId
 * - providerId
 * - craftCategoryId (filters by provider craft)
 * - area (filters by provider area OR client area) [exact match]
 * - q (search in: id (if numeric) / note / client name+phone+area / provider name+phone+area / craft name)
 */
exports.listRequests = async (req, res) => {
  const { status, clientId, providerId, craftCategoryId, area, q } = req.query;

  const where = {};

  if (status) {
    const s = String(status);
    if (!isAllowedStatus(s)) {
      return res.status(400).json({ message: "Invalid status filter" });
    }
    where.status = s;
  }

  if (clientId) where.clientId = Number(clientId);
  if (providerId) where.providerId = Number(providerId);

  const providerWhere = {};
  if (craftCategoryId) providerWhere.craftCategoryId = Number(craftCategoryId);
  if (area) providerWhere.area = String(area);

  const clientWhere = {};
  if (area) clientWhere.area = String(area);

  const qStr = q ? String(q).trim() : "";
  if (qStr) {
    const like = `%${qStr}%`;

    const or = [
      // note
      { note: { [Op.like]: like } },

      // client fields
      Sequelize.where(Sequelize.col("Client.name"), { [Op.like]: like }),
      Sequelize.where(Sequelize.col("Client.phone"), { [Op.like]: like }),
      Sequelize.where(Sequelize.col("Client.area"), { [Op.like]: like }),

      // provider fields
      Sequelize.where(Sequelize.col("Provider.name"), { [Op.like]: like }),
      Sequelize.where(Sequelize.col("Provider.phone"), { [Op.like]: like }),
      Sequelize.where(Sequelize.col("Provider.area"), { [Op.like]: like }),

      // craft name
      Sequelize.where(Sequelize.col("Provider->CraftCategory.name"), { [Op.like]: like }),
    ];

    const qNum = toInt(qStr);
    if (qNum != null) or.push({ id: qNum });

    where[Op.and] = where[Op.and] || [];
    where[Op.and].push({ [Op.or]: or });
  }

  const items = await ServiceRequest.findAll({
    where,
    attributes: REQUEST_ATTRS,
    order: [["id", "DESC"]],
    include: [
      {
        model: Client,
        where: Object.keys(clientWhere).length ? clientWhere : undefined,
        required: Object.keys(clientWhere).length > 0,
        attributes: ["id", "name", "phone", "area", "address"],
      },
      {
        model: Provider,
        where: Object.keys(providerWhere).length ? providerWhere : undefined,
        required: Object.keys(providerWhere).length > 0,
        attributes: ["id", "name", "phone", "area", "address", "craftCategoryId"],
        include: [{ model: CraftCategory, attributes: ["id", "name", "slug"] }],
      },
    ],
  });

  res.json({ items });
};

exports.getRequest = async (req, res) => {
  const id = Number(req.params.id);

  const item = await loadFullItem(id);
  if (!item) return res.status(404).json({ message: "Request not found" });

  res.json({ item });
};

/**
 * POST /api/dashboard/requests
 * Body: { clientId, providerId, note? }
 * ✅ For Postman testing
 */
exports.createRequest = async (req, res) => {
  const clientId = toInt(req.body?.clientId);
  const providerId = toInt(req.body?.providerId);
  const note = req.body?.note != null ? String(req.body.note) : null;

  if (!clientId || !providerId) {
    return res.status(400).json({ message: "clientId and providerId are required" });
  }

  // verify relations exist (DX for Postman)
  const [client, provider] = await Promise.all([
    Client.findByPk(clientId, { attributes: ["id"] }),
    Provider.findByPk(providerId, { attributes: ["id"] }),
  ]);

  if (!client) return res.status(400).json({ message: "Client not found" });
  if (!provider) return res.status(400).json({ message: "Provider not found" });

  const created = await ServiceRequest.create({
    clientId,
    providerId,
    note,
    // status default is "pending" from model
  });

  const item = await loadFullItem(created.id);
  res.status(201).json({ item });
};

/**
 * PATCH /api/dashboard/requests/:id/status
 * Body: { status: pending|accepted|rejected }
 */
exports.setStatus = async (req, res) => {
  const id = Number(req.params.id);
  const status = toStr(req.body?.status);

  if (!isAllowedStatus(status)) {
    return res.status(400).json({ message: "Invalid status" });
  }

  const item = await ServiceRequest.findByPk(id);
  if (!item) return res.status(404).json({ message: "Request not found" });

  const now = new Date();
  const patch = { status };

  if (status === "accepted") {
    patch.acceptedAt = now;
    patch.rejectedAt = null;
  } else if (status === "rejected") {
    patch.rejectedAt = now;
    patch.acceptedAt = null;
  } else {
    // pending
    patch.acceptedAt = null;
    patch.rejectedAt = null;
  }

  await item.update(patch);

  const full = await loadFullItem(id);
  res.json({ item: full });
};

/**
 * DELETE /api/dashboard/requests/:id
 */
exports.deleteRequest = async (req, res) => {
  const id = Number(req.params.id);

  const item = await ServiceRequest.findByPk(id, { attributes: ["id"] });
  if (!item) return res.status(404).json({ message: "Request not found" });

  await ServiceRequest.destroy({ where: { id } });
  res.json({ ok: true });
};

/**
 * GET /api/dashboard/requests/history/client/:clientId
 */
exports.clientHistory = async (req, res) => {
  const clientId = Number(req.params.clientId);

  const items = await ServiceRequest.findAll({
    where: { clientId },
    attributes: REQUEST_ATTRS,
    order: [["id", "DESC"]],
    include: [
      {
        model: Provider,
        attributes: ["id", "name", "phone", "area", "address", "craftCategoryId"],
        include: [{ model: CraftCategory, attributes: ["id", "name", "slug"] }],
      },
    ],
  });

  res.json({ clientId, items });
};

/**
 * GET /api/dashboard/requests/history/provider/:providerId
 */
exports.providerHistory = async (req, res) => {
  const providerId = Number(req.params.providerId);

  const items = await ServiceRequest.findAll({
    where: { providerId },
    attributes: REQUEST_ATTRS,
    order: [["id", "DESC"]],
    include: [{ model: Client, attributes: ["id", "name", "phone", "area", "address"] }],
  });

  res.json({ providerId, items });
};

/**
 * GET /api/dashboard/requests/stats
 * - counts per status (pending/accepted/rejected)
 * - counts per craft
 */
exports.stats = async (req, res) => {
  const { fn, col } = Sequelize;

  // per status (dashboard statuses only)
  const statusRows = await ServiceRequest.findAll({
    attributes: ["status", [fn("COUNT", col("ServiceRequest.id")), "count"]],
    where: { status: { [Op.in]: ["pending", "accepted", "rejected"] } },
    group: ["status"],
    raw: true,
  });

  const perStatus = { pending: 0, accepted: 0, rejected: 0 };
  for (const r of statusRows) {
    if (r.status in perStatus) perStatus[r.status] = Number(r.count);
  }

  // per craft
  const craftRows = await ServiceRequest.findAll({
    attributes: [
      [col("Provider.craftCategoryId"), "craftCategoryId"],
      [col("Provider->CraftCategory.name"), "craftName"],
      [fn("COUNT", col("ServiceRequest.id")), "count"],
    ],
    include: [
      {
        model: Provider,
        attributes: [],
        required: true,
        include: [{ model: CraftCategory, attributes: [], required: false }],
      },
    ],
    where: { status: { [Op.in]: ["pending", "accepted", "rejected"] } },
    group: [
      "Provider.craftCategoryId",
      "Provider->CraftCategory.id",
      "Provider->CraftCategory.name",
    ],
    raw: true,
  });

  const perCraft = craftRows
    .map((r) => ({
      craftCategoryId: Number(r.craftCategoryId),
      craftName: r.craftName || null,
      count: Number(r.count),
    }))
    .sort((a, b) => b.count - a.count);

  const totalRequests = perStatus.pending + perStatus.accepted + perStatus.rejected;

  res.json({
    totalRequests,
    perStatus,
    perCraft,
  });
};
