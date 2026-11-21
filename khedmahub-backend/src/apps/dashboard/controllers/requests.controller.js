const { Op, Sequelize } = require("sequelize");
const {
  sequelize,
  ServiceRequest,
  Client,
  Provider,
  CraftCategory,
} = require("../../../models");
const {
  REQUEST_STATUS_SET,
  emptyRequestStatusCounts,
} = require("../../../constants/dashboardStatuses");

/**
 * Explicit request attributes
 * (بنرجّع اللي الـ dashboard محتاجه فقط)
 */
const REQUEST_ATTRS = [
  "id",
  "orderNumber",
  "clientId",
  "providerId",
  "note",
  "status",
  "price",
  "priceOfferStatus",
  "createdAt",
  "updatedAt",
  "acceptedAt",
  "rejectedAt",
  "cancelledAt",
  "providerCompletedAt",
  "clientConfirmedAt",
  "completedAt",
];

/**
 * Explicit allowlists for administrative order writes. Anything else in the
 * request body is rejected — never assigned to the model.
 */
const CREATE_ORDER_FIELDS = new Set([
  "clientId",
  "providerId",
  "craftCategoryId",
  "status",
  "price",
  "note",
]);
const UPDATE_ORDER_FIELDS = new Set([
  "clientId",
  "providerId",
  "craftCategoryId",
  "status",
  "price",
  "note",
]);

/**
 * Dashboard allowed statuses — ALL six values of the service_requests enum.
 * Sourced from the shared constant so list filtering and stats aggregation
 * cannot drift from the overview endpoint.
 */
function isAllowedStatus(s) {
  return REQUEST_STATUS_SET.has(String(s));
}

/**
 * Statuses the dashboard is allowed to SET via quick actions. These are the
 * only transitions with defined business rules (TRANSITIONS below); the other
 * three statuses (awaiting_client_confirmation / completed / cancelled) are
 * managed by their own flows and are never assigned arbitrarily here.
 */
const SETTABLE_STATUSES = new Set(["pending", "accepted", "rejected"]);

function toInt(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function toStr(v) {
  return String(v ?? "").trim();
}

/** Strict positive-integer id for path params (NaN/floats must not reach the DB). */
function toId(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Reject any client-supplied key outside the explicit allowlist. */
function unknownFields(body, allowed) {
  return Object.keys(body || {}).filter((key) => !allowed.has(key));
}

/** Strict non-negative integer price (the DB column is INTEGER). */
function toPrice(v) {
  if (v === undefined) return { ok: true, value: 0 };
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 1000000000) {
    return { ok: false, message: "price must be a non-negative integer" };
  }
  return { ok: true, value: n };
}

/** Strict optional note with the same limit as the existing note route. */
function toNote(v, fallback = null) {
  if (v === undefined) return { ok: true, value: fallback };
  if (v !== null && typeof v !== "string") {
    return { ok: false, message: "note must be a string or null" };
  }
  if (typeof v === "string" && v.length > 2000) {
    return { ok: false, message: "note is too long" };
  }
  return { ok: true, value: typeof v === "string" ? v.trim() : null };
}

/**
 * Keep status metadata consistent for administrative writes. Every status
 * timestamp is assigned explicitly so a manual override can never leave a
 * stale decision/completion value behind.
 */
function statusTimestampPatch(status, now, previous = {}) {
  const prev = (key) => previous[key] || null;
  const empty = {
    acceptedAt: null,
    rejectedAt: null,
    cancelledAt: null,
    providerCompletedAt: null,
    clientConfirmedAt: null,
    completedAt: null,
  };

  switch (status) {
    case "pending":
      return { ...empty };
    case "accepted":
      return { ...empty, acceptedAt: prev("acceptedAt") || now };
    case "rejected":
      return { ...empty, rejectedAt: prev("rejectedAt") || now };
    case "awaiting_client_confirmation":
      return {
        ...empty,
        acceptedAt: prev("acceptedAt") || now,
        providerCompletedAt: now,
      };
    case "completed":
      return {
        ...empty,
        acceptedAt: prev("acceptedAt") || now,
        providerCompletedAt: prev("providerCompletedAt") || now,
        clientConfirmedAt: now,
        completedAt: now,
      };
    case "cancelled":
      return {
        ...empty,
        acceptedAt: prev("acceptedAt"),
        rejectedAt: prev("rejectedAt"),
        cancelledAt: now,
      };
    default:
      return { ...empty };
  }
}

/** Backend-only business reference, derived from the immutable primary key. */
function formatOrderNumber(id) {
  return `KH-${String(id).padStart(6, "0")}`;
}

/**
 * Independently verify every selected relation. `craftCategoryId` is a
 * validation context (the order stores only providerId); when supplied it
 * must match the provider's own craft category.
 */
async function verifyOrderRelations(clientId, providerId, craftCategoryId, transaction) {
  const options = { transaction };
  const [client, provider, craft] = await Promise.all([
    Client.findByPk(clientId, { attributes: ["id"], ...options }),
    Provider.findByPk(providerId, {
      attributes: ["id", "craftCategoryId"],
      ...options,
    }),
    craftCategoryId
      ? CraftCategory.findByPk(craftCategoryId, { attributes: ["id"], ...options })
      : Promise.resolve(null),
  ]);

  if (!client) return { status: 404, message: "Client not found" };
  if (!provider) return { status: 404, message: "Provider not found" };
  if (craftCategoryId && !craft) {
    return { status: 404, message: "Craft category not found" };
  }
  if (craftCategoryId && Number(provider.craftCategoryId) !== Number(craftCategoryId)) {
    return {
      status: 409,
      message: "Provider does not belong to the selected craft category",
    };
  }
  return { ok: true, provider };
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
 * - status: any of the six request statuses
 *   (pending | accepted | rejected | awaiting_client_confirmation | completed | cancelled)
 * - clientId
 * - providerId
 * - craftCategoryId (filters by provider craft)
 * - area (filters by provider area OR client area) [exact match]
 * - q (search in: id (if numeric) / note / client name+phone+area / provider name+phone+area / craft name)
 * - olderThanDays: created before N days ago; works alone or with any other filter
 */
exports.listRequests = async (req, res) => {
  const { status, clientId, providerId, craftCategoryId, area, q, olderThanDays } = req.query;

  let olderThanDaysNum = null;
  if (olderThanDays != null) {
    const n = Number(olderThanDays);
    if (!Number.isInteger(n) || n < 1 || n > 3650) {
      return res.status(400).json({ message: "olderThanDays must be a positive integer" });
    }
    olderThanDaysNum = n;
  }

  const where = {};

  if (status) {
    const s = String(status);
    if (!isAllowedStatus(s)) {
      return res.status(400).json({ message: "Invalid status filter" });
    }
    where.status = s;
  }

  if (olderThanDaysNum != null) {
    where.createdAt = {
      [Op.lt]: Sequelize.literal(`DATE_SUB(NOW(), INTERVAL ${olderThanDaysNum} DAY)`),
    };
  }

  // Numeric query params must be valid integers — NaN would reach Sequelize
  // and produce a raw SQL error.
  const intParam = (v) => {
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : null;
  };

  const clientIdNum = intParam(clientId);
  const providerIdNum = intParam(providerId);
  const craftCategoryIdNum = intParam(craftCategoryId);
  if (clientId && clientIdNum == null) return res.status(400).json({ message: "clientId must be a positive integer" });
  if (providerId && providerIdNum == null) return res.status(400).json({ message: "providerId must be a positive integer" });
  if (craftCategoryId && craftCategoryIdNum == null) return res.status(400).json({ message: "craftCategoryId must be a positive integer" });

  if (clientIdNum != null) where.clientId = clientIdNum;
  if (providerIdNum != null) where.providerId = providerIdNum;

  const providerWhere = {};
  if (craftCategoryIdNum != null) providerWhere.craftCategoryId = craftCategoryIdNum;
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

  // Backward-compatible pagination: no limit param = full list (existing
  // behavior); with limit = paged response including total.
  const limitRaw = toInt(req.query.limit);
  const paginate = limitRaw != null;
  const limit = paginate ? Math.min(Math.max(limitRaw, 1), 500) : null;
  const offset = paginate ? Math.max(toInt(req.query.offset) ?? 0, 0) : 0;

  const listOptions = {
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
  };

  if (paginate) {
    const { rows, count } = await ServiceRequest.findAndCountAll({
      ...listOptions,
      limit,
      offset,
      distinct: true,
    });
    return res.json({ items: rows, total: count, limit, offset });
  }

  const items = await ServiceRequest.findAll(listOptions);

  res.json({ items });
};

exports.getRequest = async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid request id" });

  const item = await loadFullItem(id);
  if (!item) return res.status(404).json({ message: "Request not found" });

  res.json({ item });
};

/**
 * POST /api/dashboard/requests
 * Body: { clientId, providerId, craftCategoryId?, status?, price?, note? }
 *
 * Administrative creation. The order number is generated here from the
 * inserted primary key; it is never accepted from the client.
 */
exports.createRequest = async (req, res) => {
  const body = req.body || {};
  const unknown = unknownFields(body, CREATE_ORDER_FIELDS);
  if (unknown.length) {
    return res.status(400).json({ message: `Unsupported field(s): ${unknown.join(", ")}` });
  }

  const clientId = toId(body.clientId);
  const providerId = toId(body.providerId);
  const craftCategoryId =
    body.craftCategoryId !== undefined && body.craftCategoryId !== null
      ? toId(body.craftCategoryId)
      : null;

  if (!clientId || !providerId) {
    return res.status(400).json({ message: "clientId and providerId are required" });
  }
  if (body.craftCategoryId != null && !craftCategoryId) {
    return res.status(400).json({ message: "craftCategoryId must be a positive integer" });
  }

  const status = body.status !== undefined ? toStr(body.status) : "pending";
  if (!isAllowedStatus(status)) {
    return res.status(400).json({ message: "Invalid status" });
  }

  const price = toPrice(body.price);
  if (!price.ok) return res.status(400).json({ message: price.message });

  const note = toNote(body.note);
  if (!note.ok) return res.status(400).json({ message: note.message });

  let createdId;
  try {
    createdId = await sequelize.transaction(async (transaction) => {
      const relation = await verifyOrderRelations(
        clientId,
        providerId,
        craftCategoryId,
        transaction
      );
      if (!relation.ok) {
        const err = new Error(relation.message);
        err.statusCode = relation.status;
        throw err;
      }

      const created = await ServiceRequest.create(
        {
          clientId,
          providerId,
          note: note.value,
          status,
          price: price.value,
          ...statusTimestampPatch(status, new Date()),
        },
        { transaction }
      );

      await created.update({ orderNumber: formatOrderNumber(created.id) }, { transaction });
      return created.id;
    });
  } catch (err) {
    const code = err?.statusCode || 500;
    return res.status(code).json({ message: err?.message || "Could not create order" });
  }

  const item = await loadFullItem(createdId);
  res.status(201).json({ item });
};

/**
 * PATCH /api/dashboard/requests/:id
 * Administrative full update. This is intentionally separate from the
 * workflow /:id/status route so normal transition rules remain untouched.
 *
 * Body (all optional, but at least one required):
 * { clientId, providerId, craftCategoryId, status, price, note }
 */
exports.updateRequest = async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid request id" });

  const body = req.body || {};
  const unknown = unknownFields(body, UPDATE_ORDER_FIELDS);
  if (unknown.length) {
    return res.status(400).json({ message: `Unsupported field(s): ${unknown.join(", ")}` });
  }
  if (Object.keys(body).length === 0) {
    return res.status(400).json({ message: "At least one editable field is required" });
  }

  const item = await ServiceRequest.findByPk(id);
  if (!item) return res.status(404).json({ message: "Request not found" });

  const patch = {};

  if (Object.prototype.hasOwnProperty.call(body, "clientId")) {
    const clientId = toId(body.clientId);
    if (!clientId) return res.status(400).json({ message: "clientId must be a positive integer" });
    patch.clientId = clientId;
  }

  if (Object.prototype.hasOwnProperty.call(body, "providerId")) {
    const providerId = toId(body.providerId);
    if (!providerId) {
      return res.status(400).json({ message: "providerId must be a positive integer" });
    }
    patch.providerId = providerId;
  }

  if (Object.prototype.hasOwnProperty.call(body, "craftCategoryId")) {
    if (body.craftCategoryId === null) {
      return res.status(400).json({ message: "craftCategoryId must be a positive integer" });
    }
    const craftCategoryId = toId(body.craftCategoryId);
    if (!craftCategoryId) {
      return res.status(400).json({ message: "craftCategoryId must be a positive integer" });
    }
    // Validation context only — never persisted on the order.
    patch.__craftCategoryId = craftCategoryId;
  }

  if (Object.prototype.hasOwnProperty.call(body, "status")) {
    const status = toStr(body.status);
    if (!isAllowedStatus(status)) return res.status(400).json({ message: "Invalid status" });
    patch.status = status;
  }

  if (Object.prototype.hasOwnProperty.call(body, "price")) {
    const price = toPrice(body.price);
    if (!price.ok) return res.status(400).json({ message: price.message });
    patch.price = price.value;
  }

  if (Object.prototype.hasOwnProperty.call(body, "note")) {
    const note = toNote(body.note, item.note);
    if (!note.ok) return res.status(400).json({ message: note.message });
    patch.note = note.value;
  }

  const craftCategoryId = Object.prototype.hasOwnProperty.call(patch, "__craftCategoryId")
    ? patch.__craftCategoryId
    : null;
  delete patch.__craftCategoryId;

  const finalClientId = patch.clientId ?? item.clientId;
  const finalProviderId = patch.providerId ?? item.providerId;
  const finalStatus = patch.status ?? item.status;

  try {
    await sequelize.transaction(async (transaction) => {
      const relation = await verifyOrderRelations(
        finalClientId,
        finalProviderId,
        craftCategoryId,
        transaction
      );
      if (!relation.ok) {
        const err = new Error(relation.message);
        err.statusCode = relation.status;
        throw err;
      }

      if (finalStatus !== item.status) {
        Object.assign(
          patch,
          statusTimestampPatch(finalStatus, new Date(), item)
        );
      }

      await item.update(patch, { transaction });
    });
  } catch (err) {
    const code = err?.statusCode || 500;
    return res.status(code).json({ message: err?.message || "Could not update order" });
  }

  const full = await loadFullItem(id);
  res.json({ item: full });
};

/**
 * PATCH /api/dashboard/requests/:id/note
 * Body: { note: string|null }
 *
 * Note-only edit. IDs, ownership, timestamps, price and status are never
 * accepted here; status changes must continue through /:id/status.
 */
exports.updateNote = async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid request id" });

  const body = req.body || {};
  if (!Object.prototype.hasOwnProperty.call(body, "note")) {
    return res.status(400).json({ message: "note is required" });
  }

  const note = body.note;
  if (note !== null && typeof note !== "string") {
    return res.status(400).json({ message: "note must be a string or null" });
  }
  if (typeof note === "string" && note.length > 2000) {
    return res.status(400).json({ message: "note is too long" });
  }

  const item = await ServiceRequest.findByPk(id, { attributes: ["id"] });
  if (!item) return res.status(404).json({ message: "Request not found" });

  await ServiceRequest.update({ note: note === null ? null : note.trim() }, { where: { id } });

  const full = await loadFullItem(id);
  res.json({ item: full });
};

/**
 * PATCH /api/dashboard/requests/:id/status
 * Body: { status: pending|accepted|rejected }
 * Only the three statuses with defined dashboard transitions are settable;
 * awaiting_client_confirmation / completed / cancelled keep their own flows.
 */
exports.setStatus = async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid request id" });

  const status = toStr(req.body?.status);

  if (!SETTABLE_STATUSES.has(status)) {
    return res.status(400).json({ message: "Invalid status" });
  }

  const item = await ServiceRequest.findByPk(id);
  if (!item) return res.status(404).json({ message: "Request not found" });

  // Transition rules: pending -> accepted|rejected. A decided request
  // (accepted/rejected) may be switched to the other decision, but never
  // silently reverted to pending.
  const TRANSITIONS = {
    pending: new Set(["pending", "accepted", "rejected"]),
    accepted: new Set(["accepted", "rejected"]),
    rejected: new Set(["rejected", "accepted"]),
  };
  const current = String(item.status || "pending");
  if (current !== "pending" && !TRANSITIONS[current]?.has(status)) {
    return res.status(409).json({
      message: `Cannot change status from "${current}" to "${status}".`,
    });
  }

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
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid request id" });

  const item = await ServiceRequest.findByPk(id, { attributes: ["id"] });
  if (!item) return res.status(404).json({ message: "Request not found" });

  await ServiceRequest.destroy({ where: { id } });
  res.json({ ok: true });
};

/**
 * GET /api/dashboard/requests/history/client/:clientId
 */
exports.clientHistory = async (req, res) => {
  const clientId = toId(req.params.clientId);
  if (!clientId) return res.status(400).json({ message: "Invalid client id" });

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
  const providerId = toId(req.params.providerId);
  if (!providerId) return res.status(400).json({ message: "Invalid provider id" });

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
 * - totalRequests: every order in the table, regardless of status
 * - counts per status (all six statuses of the enum)
 * - counts per craft (all statuses, so it sums to totalRequests)
 */
exports.stats = async (req, res) => {
  const { fn, col } = Sequelize;

  // per status (all six) — no WHERE filter: Total Orders = full table count
  const statusRows = await ServiceRequest.findAll({
    attributes: ["status", [fn("COUNT", col("ServiceRequest.id")), "count"]],
    group: ["status"],
    raw: true,
  });

  const perStatus = emptyRequestStatusCounts();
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
    where: {},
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

  // Total Orders = every order regardless of status (database-driven — never
  // hardcoded), consistent with the unfiltered orders table.
  const totalRequests = Object.values(perStatus).reduce((sum, n) => sum + n, 0);

  res.json({
    totalRequests,
    perStatus,
    perCraft,
  });
};
