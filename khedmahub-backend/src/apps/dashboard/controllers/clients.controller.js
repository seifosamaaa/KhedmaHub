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
