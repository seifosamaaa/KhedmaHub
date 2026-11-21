const { Op } = require("sequelize");
const { Client, ServiceRequest, ProviderReview, ClientReview } = require("../../../models");
const { hashPassword } = require("../../../utils/password");
const { validatePassword, passwordPolicyMessage } = require("../../../utils/passwordPolicy");

/**
 * GET /api/dashboard/clients
 *
 * AUTHORIZATION / PII NOTE (documented business policy — unchanged this phase):
 * any authenticated Dashboard account (role "admin" OR "user") can list client
 * personal data (name, phone, area, address). This matches the current
 * "review" workflow but is the widest PII surface in the product.
 * Recommendation (needs owner approval): restrict reads to role "admin", or
 * return a redacted list (no address/lat-lng) for role "user".
 */
exports.getAllClients = async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit || "20", 10), 1), 200);
  const offset = Math.max(parseInt(req.query.offset || "0", 10), 0);
  const q = String(req.query.q || "").trim();

  const where = {};
  if (q) {
    where[Op.or] = [
      { name: { [Op.like]: `%${q}%` } },
      { phone: { [Op.like]: `%${q}%` } },
    ];
  }

  const { rows, count } = await Client.findAndCountAll({
    where,
    limit,
    offset,
    order: [["id", "DESC"]],
    attributes: ["id", "name", "phone", "area", "address", "lat", "lng", "createdAt", "updatedAt"],
  });

  res.json({ total: count, limit, offset, items: rows });
};

exports.deleteClient = async (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid id" });

  const client = await Client.findByPk(id);
  if (!client) return res.status(404).json({ message: "Client not found" });

  // Deleting a client must never silently destroy their order history.
  // (Once migrations/2026-11-11-fk-delete-policy.sql is applied the DB also
  // enforces this with ON DELETE RESTRICT.)
  const requestCount = await ServiceRequest.count({ where: { clientId: id } });
  if (requestCount > 0) {
    return res.status(409).json({
      message:
        "Cannot delete client with existing service requests. Delete or reassign their requests first.",
      requestCount,
    });
  }

  // Reviews are historical records (the FK migration will enforce this at DB
  // level with ON DELETE RESTRICT) — refuse here with a clear message first.
  const reviewCount = await Promise.all([
    ProviderReview.count({ where: { clientId: id } }),
    ClientReview.count({ where: { clientId: id } }),
  ]).then(([a, b]) => a + b);

  if (reviewCount > 0) {
    return res.status(409).json({
      message: "Cannot delete client with existing reviews.",
      reviewCount,
    });
  }

  await client.destroy();
  res.json({ ok: true });
};

/** Strict positive integer for path params. */
function toId(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function cleanString(value, max) {
  const text = String(value ?? '').trim();
  if (!text) return { ok: false, value: null };
  if (text.length > max) return { ok: false, value: null };
  return { ok: true, value: text };
}

function cleanOptionalString(value, max) {
  if (value === undefined || value === null) return { ok: true, value: null };
  const text = String(value).trim();
  if (text.length > max) return { ok: false, value: null };
  return { ok: true, value: text || null };
}

function cleanCoordinate(value, min, max) {
  if (value === undefined || value === null || value === '') return { ok: true, value: null };
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) return { ok: false, value: null };
  return { ok: true, value: n };
}

function serializeClient(client) {
  return {
    id: client.id,
    name: client.name,
    phone: client.phone,
    area: client.area,
    address: client.address,
    lat: client.lat,
    lng: client.lng,
    createdAt: client.createdAt,
    updatedAt: client.updatedAt,
  };
}

/**
 * PATCH /api/dashboard/clients/:id
 *
 * Editable fields are explicitly allowlisted. Credentials, ratings, ids and
 * timestamps are never accepted from the request body.
 */
exports.updateClient = async (req, res) => {
  const id = toId(req.params.id);
  if (!id) return res.status(400).json({ message: 'Invalid id' });

  const client = await Client.findByPk(id);
  if (!client) return res.status(404).json({ message: 'Client not found' });

  const body = req.body || {};
  const allowed = ['name', 'phone', 'area', 'address', 'lat', 'lng'];
  const supplied = allowed.filter((field) => Object.prototype.hasOwnProperty.call(body, field));
  if (supplied.length === 0) {
    return res.status(400).json({ message: 'No fields to update' });
  }

  const patch = {};

  if (supplied.includes('name')) {
    const parsed = cleanString(body.name, 120);
    if (!parsed.ok) return res.status(400).json({ message: 'Invalid name' });
    patch.name = parsed.value;
  }

  if (supplied.includes('phone')) {
    const parsed = cleanString(body.phone, 30);
    if (!parsed.ok) return res.status(400).json({ message: 'Invalid phone' });
    patch.phone = parsed.value;
  }

  if (supplied.includes('area')) {
    const parsed = cleanOptionalString(body.area, 120);
    if (!parsed.ok) return res.status(400).json({ message: 'Invalid area' });
    patch.area = parsed.value;
  }

  if (supplied.includes('address')) {
    const parsed = cleanOptionalString(body.address, 255);
    if (!parsed.ok) return res.status(400).json({ message: 'Invalid address' });
    patch.address = parsed.value;
  }

  if (supplied.includes('lat')) {
    const parsed = cleanCoordinate(body.lat, -90, 90);
    if (!parsed.ok) return res.status(400).json({ message: 'Invalid lat' });
    patch.lat = parsed.value;
  }

  if (supplied.includes('lng')) {
    const parsed = cleanCoordinate(body.lng, -180, 180);
    if (!parsed.ok) return res.status(400).json({ message: 'Invalid lng' });
    patch.lng = parsed.value;
  }

  if (patch.phone !== undefined) {
    const conflict = await Client.findOne({
      where: { phone: patch.phone, id: { [Op.ne]: id } },
      attributes: ['id'],
    });
    if (conflict) return res.status(409).json({ message: 'Phone already exists' });
  }

  try {
    await client.update(patch);
    return res.json({ client: serializeClient(client) });
  } catch (err) {
    if (err?.name === 'SequelizeUniqueConstraintError') {
      return res.status(409).json({ message: 'Phone already exists' });
    }
    throw err;
  }
};

exports.createClient = async (req, res) => {
  const name = String(req.body.name || "").trim();
  const phone = String(req.body.phone || "").trim();
  const password = String(req.body.password || "");

  if (!name || !phone || !password) {
    return res.status(400).json({ message: "name, phone, password are required" });
  }

  const policy = validatePassword(password);
  if (!policy.ok) {
    return res.status(400).json({ message: passwordPolicyMessage(policy.errors) });
  }

  const passwordHash = await hashPassword(password);

  try {
    const client = await Client.create({
      name,
      phone,
      passwordHash,
      area: req.body.area ?? null,
      address: req.body.address ?? null,
      lat: req.body.lat ?? null,
      lng: req.body.lng ?? null,
    });

    res.status(201).json({
      client: {
        id: client.id,
        name: client.name,
        phone: client.phone,
        area: client.area,
        address: client.address,
        lat: client.lat,
        lng: client.lng,
        createdAt: client.createdAt,
        updatedAt: client.updatedAt,
      },
    });
  } catch (err) {
    if (err?.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({ message: "Phone already exists" });
    }
    throw err;
  }
};
