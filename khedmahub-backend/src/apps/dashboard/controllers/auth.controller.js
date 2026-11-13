const { Op } = require("sequelize");
const { Admin } = require("../../../models");
const { comparePassword, hashPassword } = require("../../../utils/password");
const { signToken } = require("../../../utils/jwt");
const { validatePassword, passwordPolicyMessage } = require("../../../utils/passwordPolicy");
const { issueOtp, verifyOtp, lastIssuedAt, issueResetToken, consumeResetToken, RESET_TOKEN_TTL_MS } = require("../../../utils/otp_store");
const { getTokenVersion, bumpTokenVersion } = require("../../../utils/tokenVersion");
const crypto = require("crypto");

// Resend policy: one code per email per 60s window (the UI countdown uses the
// `resendAfter` value returned by /forgot, so both sides stay in sync).
const RESEND_COOLDOWN_MS = 60 * 1000;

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
    { sub: admin.id, app: "dashboard", role, tv: await getTokenVersion(admin.id) }, // tv: session-revocation version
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
 * GET /users?limit=20&offset=0&q=emailPart&role=admin|user
 */
exports.getAllUsers = async (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit || "20", 10), 1), 200);
  const offset = Math.max(parseInt(req.query.offset || "0", 10), 0);
  const q = String(req.query.q || "").trim().toLowerCase();

  // Server-side role filter: validate against the known role set.
  const roleParam = String(req.query.role || "").trim().toLowerCase();
  if (roleParam && !ROLES.has(roleParam)) {
    return res.status(400).json({
      message: `Invalid role filter. Allowed values: ${[...ROLES].join(", ")}`,
    });
  }

  const where = {};
  if (q) where.email = { [Op.like]: `%${q}%` };
  if (roleParam) where.role = roleParam;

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
  const policy = validatePassword(password);
  if (!policy.ok) {
    return res.status(400).json({ message: passwordPolicyMessage(policy.errors) });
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
    const policy = validatePassword(password);
    if (!policy.ok) {
      return res.status(400).json({ message: passwordPolicyMessage(policy.errors) });
    }
    patch.passwordHash = await hashPassword(password);
    // Session revocation happens after a successful update (see below).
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
    // Revoke the target user's outstanding sessions only after the change is
    // actually persisted (a failed update must not log them out).
    if (patch.passwordHash !== undefined) {
      await bumpTokenVersion(id);
    }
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

/**
 * POST /auth/forgot   { email }
 * Issues a 6-digit OTP (10 min TTL, single use, 5 wrong attempts invalidate).
 * Response is identical whether or not the email exists (no account
 * enumeration). OTP is disclosed ONLY outside production (dev convenience).
 * Production delivery requires an SMS/email provider (NOT configured — blocked).
 */
exports.forgotPassword = async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  if (!email) {
    return res.status(400).json({ message: "email is required" });
  }

  const generic = {
    message:
      "If the email belongs to an account, a verification code has been sent.",
  };

  // Resend policy: one code per email per RESEND_COOLDOWN_MS. Applies to known
  // accounts only (unknown emails get the generic response without state).
  const issuedAt = lastIssuedAt("password-reset", email);
  if (issuedAt && Date.now() - issuedAt < RESEND_COOLDOWN_MS) {
    const retryAfter = Math.ceil(
      (RESEND_COOLDOWN_MS - (Date.now() - issuedAt)) / 1000
    );
    return res.status(429).json({
      message: `Please wait ${retryAfter}s before requesting a new code.`,
      retryAfter,
    });
  }

  const admin = await Admin.findOne({ where: { email } });
  if (!admin) return res.json(generic); // same shape, no enumeration

  const code = issueOtp("password-reset", email);
  if (!code) return res.status(500).json({ message: "Could not start recovery" });

  const isDev = process.env.NODE_ENV !== "production";
  return res.json({
    ...generic,
    resendAfter: RESEND_COOLDOWN_MS / 1000,
    // DEV ONLY — never present in production responses/logs.
    devOtp: isDev ? code : undefined,
  });
};

/**
 * POST /auth/verify-reset   { email, code }
 * Validates the OTP and issues a short-lived (10 min), single-use,
 * account-bound reset token. The New-Password step is authorized ONLY by this
 * token — the frontend must never treat "a code was typed" as verification.
 */
exports.verifyResetCode = async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const code = String(req.body.code || "");

  if (!email || !code) {
    return res.status(400).json({ message: "email and code are required" });
  }

  if (!verifyOtp("password-reset", email, code)) {
    return res.status(400).json({ message: "Invalid or expired verification code" });
  }

  const admin = await Admin.findOne({ where: { email }, attributes: ["id"] });
  if (!admin) {
    // Do not reveal account existence; the OTP was consumed either way.
    return res.status(400).json({ message: "Invalid or expired verification code" });
  }

  const resetToken = issueResetToken(email);
  if (!resetToken) {
    return res.status(500).json({ message: "Could not start password reset" });
  }

  return res.json({
    message: "Code verified.",
    resetToken, // short-lived, single-use, bound to this account
    expiresIn: RESET_TOKEN_TTL_MS / 1000,
  });
};

/**
 * POST /auth/reset   { email, resetToken, password }
 * Requires the reset authorization issued by /auth/verify-reset. A typed OTP
 * alone (or a direct call to this endpoint without a token) can never work.
 */
exports.resetPassword = async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const resetToken = String(req.body.resetToken || "");
  const password = String(req.body.password || "");

  if (!email || !resetToken || !password) {
    return res.status(400).json({
      message: "email, resetToken and password are required",
    });
  }

  // Validate the policy BEFORE consuming the authorization, so a weak password
  // does not burn the reset token (the user can retry with the same token).
  const policy = validatePassword(password);
  if (!policy.ok) {
    return res.status(400).json({ message: passwordPolicyMessage(policy.errors) });
  }

  const auth = consumeResetToken(email, resetToken);
  if (!auth.ok) {
    // Deliberately generic: the reason (missing/used/expired/mismatch) is kept
    // out of the response — it would reveal authorization state to an attacker
    // holding a guessed token.
    return res.status(400).json({
      message: "Invalid or expired reset authorization. Please verify the code again.",
    });
  }

  const admin = await Admin.findOne({ where: { email } });
  if (!admin) {
    return res.status(400).json({
      message: "Invalid or expired reset authorization. Please verify the code again.",
    });
  }

  admin.passwordHash = await hashPassword(password);
  await admin.save();
  // Revoke existing sessions AFTER the password is actually changed, and pass
  // the numeric id (a Model instance would bind as an invalid SQL parameter).
  await bumpTokenVersion(admin.id);

  return res.json({ message: "Password updated successfully" });
};
