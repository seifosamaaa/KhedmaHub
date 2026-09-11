const { Client } = require("../../../models");
const { hashPassword, comparePassword } = require("../../../utils/password");
const { signToken } = require("../../../utils/jwt");
const { issueOtp, verifyOtp, normalizePhone } = require("../../../utils/otp_store");

exports.register = async (req, res) => {
  const { name, phone, password, area, address, lat, lng } = req.body;

  if (!name || !phone || !password) {
    return res.status(400).json({ message: "name, phone, password are required" });
  }

  const exists = await Client.findOne({ where: { phone } });
  if (exists) return res.status(409).json({ message: "Phone already used" });

  const passwordHash = await hashPassword(password);

  const client = await Client.create({
    name,
    phone,
    passwordHash,
    area: area || null,
    address: address || null,
    lat: lat ?? null,
    lng: lng ?? null,
  });

  const token = signToken(
    { sub: client.id, app: "client" },
    process.env.JWT_SECRET_CLIENT,
    process.env.JWT_EXPIRES_IN || "30d"
  );

  res.status(201).json({
    token,
    client: { id: client.id, name: client.name, phone: client.phone },
  });
};

exports.login = async (req, res) => {
  const { phone, password } = req.body;
  if (!phone || !password) {
    return res.status(400).json({ message: "phone and password are required" });
  }

  const client = await Client.findOne({ where: { phone } });
  if (!client) return res.status(401).json({ message: "Invalid credentials" });

  const ok = await comparePassword(password, client.passwordHash);
  if (!ok) return res.status(401).json({ message: "Invalid credentials" });

  const token = signToken(
    { sub: client.id, app: "client" },
    process.env.JWT_SECRET_CLIENT,
    process.env.JWT_EXPIRES_IN || "30d"
  );

  res.json({
    token,
    client: { id: client.id, name: client.name, phone: client.phone },
  });
};

exports.requestPasswordOtp = async (req, res) => {
  const phone = normalizePhone(req.body?.phone);
  if (!phone) {
    return res.status(400).json({ message: "phone is required" });
  }

  const client = await Client.findOne({ where: { phone } });
  if (!client) return res.status(404).json({ message: "Client not found" });

  const otp = issueOtp("client", phone);
  res.json({ ok: true, otp, expiresIn: 600 });
};

exports.resetPassword = async (req, res) => {
  const phone = normalizePhone(req.body?.phone);
  const otp = String(req.body?.otp || "").trim();
  const password = String(req.body?.password || "").trim();

  if (!phone || !otp || !password) {
    return res.status(400).json({ message: "phone, otp, password are required" });
  }
  if (password.length < 6) {
    return res.status(400).json({ message: "password must be at least 6 chars" });
  }

  const ok = verifyOtp("client", phone, otp);
  if (!ok) return res.status(400).json({ message: "Invalid or expired OTP" });

  const client = await Client.findOne({ where: { phone } });
  if (!client) return res.status(404).json({ message: "Client not found" });

  client.passwordHash = await hashPassword(password);
  await client.save();

  res.json({ ok: true });
};

exports.changePassword = async (req, res) => {
  const clientId = req.auth?.sub;
  const currentPassword = String(req.body?.currentPassword || "");
  const newPassword = String(req.body?.newPassword || "");

  if (!currentPassword || !newPassword) {
    return res.status(400).json({ message: "currentPassword and newPassword are required" });
  }
  if (newPassword.length < 6) {
    return res.status(400).json({ message: "newPassword must be at least 6 chars" });
  }

  const client = await Client.findByPk(clientId);
  if (!client) return res.status(404).json({ message: "Client not found" });

  const ok = await comparePassword(currentPassword, client.passwordHash);
  if (!ok) return res.status(401).json({ message: "Current password is incorrect" });

  client.passwordHash = await hashPassword(newPassword);
  await client.save();

  res.json({ ok: true });
};
