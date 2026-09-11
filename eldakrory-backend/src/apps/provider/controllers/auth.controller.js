const { Provider, ProviderDocument } = require("../../../models");
const { hashPassword, comparePassword } = require("../../../utils/password");
const { signToken } = require("../../../utils/jwt");
const { issueOtp, verifyOtp, normalizePhone } = require("../../../utils/otp_store");

exports.register = async (req, res) => {
  /**
   * Provider register:
   * - status pending
   * - store docs as URLs/paths (upload integration later)
   */
  const {
    name,
    phone,
    password,
    craftCategoryId,
    area,
    address,
    lat,
    lng,
    workFrom,
    workTo,
    idFrontUrl,
    idBackUrl,
  } = req.body;

  if (!name || !phone || !password || !craftCategoryId || !idFrontUrl || !idBackUrl) {
    return res.status(400).json({
      message: "name, phone, password, craftCategoryId, idFrontUrl, idBackUrl are required",
    });
  }

  const exists = await Provider.findOne({ where: { phone } });
  if (exists) return res.status(409).json({ message: "Phone already used" });

  const passwordHash = await hashPassword(password);

  const provider = await Provider.create({
    name,
    phone,
    passwordHash,
    craftCategoryId: Number(craftCategoryId),
    area: area || null,
    address: address || null,
    lat: lat ?? null,
    lng: lng ?? null,
    workFrom: workFrom || null,
    workTo: workTo || null,
    status: "pending",
    isActive: false,
  });

  await ProviderDocument.create({
    providerId: provider.id,
    idFrontUrl,
    idBackUrl,
    reviewStatus: "pending",
  });

  res.status(201).json({
    message: "Provider registered. Waiting dashboard approval.",
    provider: { id: provider.id, name: provider.name, phone: provider.phone, status: provider.status },
  });
};

exports.login = async (req, res) => {
  const { phone, password } = req.body;
  if (!phone || !password) return res.status(400).json({ message: "phone and password are required" });

  const provider = await Provider.findOne({ where: { phone } });
  if (!provider) return res.status(401).json({ message: "Invalid credentials" });

  const ok = await comparePassword(password, provider.passwordHash);
  if (!ok) return res.status(401).json({ message: "Invalid credentials" });


  if (provider.isBlocked) {
  return res.status(403).json({ message: "Account is blocked by admin" });
}


  if (!provider.isActive || provider.status !== "active") {
    return res.status(403).json({ message: "Account is not active yet (pending dashboard approval)" });
  }

  const token = signToken(
    { sub: provider.id, app: "provider" },
    process.env.JWT_SECRET_PROVIDER,
    process.env.JWT_EXPIRES_IN || "30d"
  );

  res.json({
    token,
    provider: { id: provider.id, name: provider.name, phone: provider.phone },
  });
};

exports.requestPasswordOtp = async (req, res) => {
  const phone = normalizePhone(req.body?.phone);
  if (!phone) {
    return res.status(400).json({ message: "phone is required" });
  }

  const provider = await Provider.findOne({ where: { phone } });
  if (!provider) return res.status(404).json({ message: "Provider not found" });

  const otp = issueOtp("provider", phone);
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

  const ok = verifyOtp("provider", phone, otp);
  if (!ok) return res.status(400).json({ message: "Invalid or expired OTP" });

  const provider = await Provider.findOne({ where: { phone } });
  if (!provider) return res.status(404).json({ message: "Provider not found" });

  provider.passwordHash = await hashPassword(password);
  await provider.save();

  res.json({ ok: true });
};

exports.changePassword = async (req, res) => {
  const providerId = req.auth?.sub;
  const currentPassword = String(req.body?.currentPassword || "");
  const newPassword = String(req.body?.newPassword || "");

  if (!currentPassword || !newPassword) {
    return res.status(400).json({ message: "currentPassword and newPassword are required" });
  }
  if (newPassword.length < 6) {
    return res.status(400).json({ message: "newPassword must be at least 6 chars" });
  }

  const provider = await Provider.findByPk(providerId);
  if (!provider) return res.status(404).json({ message: "Provider not found" });

  const ok = await comparePassword(currentPassword, provider.passwordHash);
  if (!ok) return res.status(401).json({ message: "Current password is incorrect" });

  provider.passwordHash = await hashPassword(newPassword);
  await provider.save();

  res.json({ ok: true });
};
