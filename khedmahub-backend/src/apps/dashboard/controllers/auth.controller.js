const { Op } = require("sequelize");
const { sequelize } = require("../../../models");
const { Admin } = require("../../../models");
const { comparePassword, hashPassword } = require("../../../utils/password");
const { signToken } = require("../../../utils/jwt");
const { validatePassword, passwordPolicyMessage } = require("../../../utils/passwordPolicy");
const { issueOtp, verifyOtp, lastIssuedAt, issueResetToken, consumeResetToken, RESET_TOKEN_TTL_MS } = require("../../../utils/otp_store");
const { getTokenVersion, bumpTokenVersion } = require("../../../utils/tokenVersion");
const demoSession = require("../../../services/demoSession");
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
    attributes: ["id", "email", "role", "passwordHash", "isDemo"], // <-- هنا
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

  // ---- Demo session handling -------------------------------------------
  // The public demo account gets a managed demo session: one active demo
  // visitor at a time (DB-backed slot claim), a 2h token cap, and a `sid`
  // claim that binds the token to its demo session.
  if (admin.isDemo) {
    let session;
    try {
      session = await demoSession.createSession(admin.id);
    } catch (err) {
      if (err.code === "demo_busy") {
        return res.status(409).json({
          code: "demo_busy",
          message:
            "The demo is currently in use by another visitor. Please try again shortly.",
        });
      }
      throw err;
    }

    const token = signToken(
      {
        sub: admin.id,
        app: "dashboard",
        role,
        tv: await getTokenVersion(admin.id),
        sid: session.id, // binds the JWT to its demo session
      },
      process.env.JWT_SECRET_DASHBOARD,
      "2h" // hard cap == MAX_LIFETIME_MS
    );

    return res.json({
      token,
      admin: {
        id: admin.id,
        email: admin.email,
        role,
        isDemo: true,
        sessionExpiresAt: session.expiresAt,
      },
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
    attributes: ["id", "email", "role", "isDemo", "createdAt", "updatedAt"],
  });

  if (!admin) return res.status(401).json({ message: "Invalid token" });
  const plain = admin.toJSON();
  res.json({ admin: { ...plain, isDemo: Boolean(plain.isDemo) } });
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

  // Track whether the role actually changes: an outstanding token still carries
  // the OLD role in its claim, so a real role change must also revoke sessions
  // (same mechanism as a password change). No increment when role is unchanged.
  const roleChanged = patch.role !== undefined && patch.role !== admin.role;

  try {
    // Atomic: the account change and the session-revocation increment commit
    // together or not at all. A bump failure rolls back the update instead of
    // leaving old privileged sessions valid beside changed credentials/role.
    // A real role change revokes too: outstanding tokens still carry the OLD
    // role in their claim. No increment when the role stays the same.
    // No-op compatibility: without the tokenVersion column (migration
    // 2026-11-12-add-token-version.sql — PREPARED, not executed) the bump is a
    // graceful no-op and this behaves as a plain transactional update.
    const t = await sequelize.transaction();
    try {
      await admin.update(patch, { transaction: t });
      if (patch.passwordHash !== undefined || roleChanged) {
        await bumpTokenVersion(id, { transaction: t });
      }
      await t.commit();
    } catch (txErr) {
      await t.rollback();
      throw txErr;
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

  // Resend policy: one code per email per RESEND_COOLDOWN_MS. The cooldown is
  // tracked for EVERY requested email (known or not), so the 429/response shape
  // carries no signal about whether the account exists.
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

  // Demo-account guard: the public demo account must not be recoverable.
  // Response shape stays identical (no existence signal); no OTP is issued.
  const demoAdmin = await Admin.findOne({
    where: { email, isDemo: true },
    attributes: ["id"],
  });
  if (demoAdmin) return res.json(generic);

  // Issue the OTP unconditionally — for unknown emails too. The response shape
  // (message + resendAfter + dev-only code) is then identical for existing and
  // non-existing accounts: no field, status, or timing difference leaks
  // account existence. An OTP for an unknown email leads nowhere (verify/reset
  // look up the account and answer with the same generic rejection).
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

  const admin = await Admin.findOne({ where: { email }, attributes: ["id", "isDemo"] });
  if (!admin) {
    // Do not reveal account existence; the OTP was consumed either way.
    return res.status(400).json({ message: "Invalid or expired verification code" });
  }
  if (admin.isDemo) {
    // Demo account: not recoverable. Same rejection as a wrong code.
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
  if (admin.isDemo) {
    // Demo account: not recoverable. Same rejection as invalid authorization.
    return res.status(400).json({
      message: "Invalid or expired reset authorization. Please verify the code again.",
    });
  }

  // Atomic: password change + session revocation commit together (see updateUser).
  const t = await sequelize.transaction();
  try {
    admin.passwordHash = await hashPassword(password);
    await admin.save({ transaction: t });
    // Revoke existing sessions within the same transaction, and pass the
    // numeric id (a Model instance would bind as an invalid SQL parameter).
    await bumpTokenVersion(admin.id, { transaction: t });
    await t.commit();
  } catch (txErr) {
    await t.rollback();
    throw txErr;
  }

  return res.json({ message: "Password updated successfully" });
};
