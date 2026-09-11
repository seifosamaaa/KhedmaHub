const { Op } = require("sequelize");
const { Client } = require("../../../models");
const { hashPassword } = require("../../../utils/password");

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
