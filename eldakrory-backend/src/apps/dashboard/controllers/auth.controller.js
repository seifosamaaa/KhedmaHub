const { Op } = require("sequelize");
const { Admin } = require("../../../models");
const { comparePassword, hashPassword } = require("../../../utils/password");
const { signToken } = require("../../../utils/jwt");

const ROLES = new Set(["admin", "user"]);

function toSafeAdmin(a) {
  return {
    id: a.id,
    email: a.email,
    role: a.role,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  };
}

exports.login = async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");

  if (!email || !password) {
    return res.status(400).json({ message: "email and password are required" });
  }

  // ✅ مهم: اطلب role صراحة + passwordHash
  const admin = await Admin.findOne({
    where: { email },
    attributes: ["id", "email", "role", "passwordHash"], // <-- هنا
  });

  if (!admin) return res.status(401).json({ message: "Invalid credentials" });

  const ok = await comparePassword(password, admin.passwordHash);
  if (!ok) return res.status(401).json({ message: "Invalid credentials" });

  // ✅ لو role ناقصة في DB يبقى دي مشكلة بيانات لازم تتصلح
  const role = admin.role;
  if (!role || !ROLES.has(String(role))) {
    return res.status(500).json({
      message:
        "Account role is missing/invalid. Please set admins.role to admin/user in DB.",
    });
  }

  const token = signToken(
    { sub: admin.id, app: "dashboard", role }, // ✅ لازم role
    process.env.JWT_SECRET_DASHBOARD,
    process.env.JWT_EXPIRES_IN || "30d"
  );

  res.json({
    token,
    admin: { id: admin.id, email: admin.email, role }, // ✅ يرجّع role للواجهة كمان
  });
};

exports.me = async (req, res) => {
  const id = Number(req.auth?.sub);
  if (!id) return res.status(401).json({ message: "Invalid token" });

  const admin = await Admin.findByPk(id, {
    attributes: ["id", "email", "role", "createdAt", "updatedAt"],
  });

  if (!admin) return res.status(401).json({ message: "Invalid token" });
  res.json({ admin });
};

/**
 * GET /users?limit=20&offset=0&q=emailPart
 */
exports.getAllUsers = async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit || "20", 10), 1), 200);
  const offset = Math.max(parseInt(req.query.offset || "0", 10), 0);
  const q = String(req.query.q || "").trim().toLowerCase();

  const where = {};
  if (q) where.email = { [Op.like]: `%${q}%` };

  const { rows, count } = await Admin.findAndCountAll({
    where,
    limit,
    offset,
    order: [["id", "DESC"]],
    attributes: ["id", "email", "role", "createdAt", "updatedAt"],
  });

  res.json({
    total: count,
    limit,
    offset,
    items: rows,
  });
};

/**
 * POST /users
 * body: { email, password, role? }  role default=user
 */
exports.createUser = async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const role = String(req.body.role || "user");

  if (!email || !password) {
    return res.status(400).json({ message: "email and password are required" });
  }
  if (password.length < 8) {
    return res.status(400).json({ message: "password must be at least 8 characters" });
  }
  if (!ROLES.has(role)) {
    return res.status(400).json({ message: "role must be one of: admin, user" });
  }

  try {
    const passwordHash = await hashPassword(password);

    const admin = await Admin.create({
      email,
      passwordHash,
      role,
    });

    return res.status(201).json({ admin: toSafeAdmin(admin) });
  } catch (err) {
    if (err?.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({ message: "Email already exists" });
    }
    throw err;
  }
};

/**
 * PUT /users/:id
 * body: { email?, password?, role? }
 */
exports.updateUser = async (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid id" });

  const emailRaw = req.body.email;
  const passwordRaw = req.body.password;
  const roleRaw = req.body.role;

  const patch = {};

  if (emailRaw !== undefined) {
    const email = String(emailRaw || "").trim().toLowerCase();
    if (!email) return res.status(400).json({ message: "email cannot be empty" });
    patch.email = email;
  }

  if (passwordRaw !== undefined) {
    const password = String(passwordRaw || "");
    if (password.length < 8) {
      return res.status(400).json({ message: "password must be at least 8 characters" });
    }
    patch.passwordHash = await hashPassword(password);
  }

  if (roleRaw !== undefined) {
    const role = String(roleRaw || "");
    if (!ROLES.has(role)) {
      return res.status(400).json({ message: "role must be one of: admin, user" });
    }
    patch.role = role;
  }

  if (Object.keys(patch).length === 0) {
    return res.status(400).json({ message: "Nothing to update" });
  }

  const admin = await Admin.findByPk(id);
  if (!admin) return res.status(404).json({ message: "User not found" });

  // حماية: ما ينفعش تعمل downgrade لآخر admin
  if (patch.role === "user" && admin.role === "admin") {
    const adminsCount = await Admin.count({ where: { role: "admin" } });
    if (adminsCount <= 1) {
      return res.status(400).json({ message: "You cannot downgrade the last admin" });
    }
  }

  try {
    await admin.update(patch);
    return res.json({ admin: toSafeAdmin(admin) });
  } catch (err) {
    if (err?.name === "SequelizeUniqueConstraintError") {
      return res.status(409).json({ message: "Email already exists" });
    }
    throw err;
  }
};

/**
 * DELETE /users/:id
 */
exports.deleteUser = async (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ message: "Invalid id" });

  const authedId = Number(req.auth?.sub);
  if (authedId && id === authedId) {
    return res.status(400).json({ message: "You cannot delete your own account" });
  }

  const admin = await Admin.findByPk(id);
  if (!admin) return res.status(404).json({ message: "User not found" });

  // حماية: ما ينفعش تحذف آخر admin
  if (admin.role === "admin") {
    const adminsCount = await Admin.count({ where: { role: "admin" } });
    if (adminsCount <= 1) {
      return res.status(400).json({ message: "You cannot delete the last admin" });
    }
  }

  await admin.destroy();
  return res.json({ ok: true });
};
