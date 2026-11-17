// src/seed/demoAccount.js
// Dedicated public demo account (separate from the owner's private admin).
//
// Driven entirely by env (never hardcoded):
//   DEMO_ADMIN_EMAIL     — public demo login email
//   DEMO_ADMIN_PASSWORD  — public demo login password (intentionally public;
//                          still subject to the normal bcrypt hashing path)
//
// Behavior:
//  - Creates the account when missing, with role 'user' (least privilege:
//    every dashboard page except the admin-only Users Management) and
//    is_demo = 1.
//  - When it exists, only is_demo/role are reconciled and the password hash
//    is re-synced to the env value so deployments stay consistent.
//  - The owner's private admin account is NEVER touched.
//  - Idempotent; safe to run on every boot (production included).

const { Admin } = require("../models");
const { hashPassword } = require("../utils/password");

async function ensureDemoAccount() {
  const email = String(process.env.DEMO_ADMIN_EMAIL || "").trim().toLowerCase();
  const password = String(process.env.DEMO_ADMIN_PASSWORD || "");

  if (!email || !password) {
    console.log("[demo] DEMO_ADMIN_EMAIL / DEMO_ADMIN_PASSWORD not set — no demo account.");
    return null;
  }

  const passwordHash = await hashPassword(password);

  const existing = await Admin.findOne({ where: { email } });
  if (!existing) {
    await Admin.create({
      email,
      passwordHash,
      role: "user",
      isDemo: true,
    });
    console.log("[demo] demo account created:", email);
    return { created: true };
  }

  // Existing account (could be a stale demo or, defensively, someone else's
  // email): only take ownership if it is already the demo account. We never
  // convert a normal account into the demo account implicitly.
  if (!existing.isDemo) {
    console.warn(
      `[demo] ${email} exists but is NOT the demo account — leaving it untouched. ` +
        `Pick a different DEMO_ADMIN_EMAIL.`
    );
    return null;
  }

  const updates = {};
  if (existing.passwordHash !== passwordHash) updates.passwordHash = passwordHash;
  if (existing.role !== "user") updates.role = "user";
  if (Object.keys(updates).length) {
    await existing.update(updates);
    console.log("[demo] demo account reconciled:", email);
  }
  return { created: false };
}

module.exports = { ensureDemoAccount };
