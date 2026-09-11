/**
 * Auto Seed (DEV):
 * - Runs on server startup when AUTO_SEED=true
 * - Idempotent: creates records only if missing
 * - Safe: does not overwrite existing rows (except: fixes missing/invalid role)
 *
 * Notes:
 * - Craft categories were previously seeded with garbled strings due to encoding.
 * - This file now seeds clean Arabic names + stable English slugs.
 * - Optional cleanup removes known bad seeded values.
 */
const { Admin, CraftCategory, ServiceCategory, sequelize } = require("../models");
const { hashPassword } = require("../utils/password");

function isAutoSeedEnabled() {
  return String(process.env.AUTO_SEED).toLowerCase() === "true";
}

function isProduction() {
  return String(process.env.NODE_ENV).toLowerCase() === "production";
}

/**
 * Ensure `admins.role` column exists in the connected DB.
 * This avoids "Unknown column 'role' in 'field list'" crashes during login queries.
 */
async function ensureAdminsRoleColumn(t) {
  const [cols] = await sequelize.query("SHOW COLUMNS FROM admins LIKE 'role'", {
    transaction: t,
  });

  if (Array.isArray(cols) && cols.length > 0) return;

  try {
    await sequelize.query(
      "ALTER TABLE admins ADD COLUMN role ENUM('admin','user') NOT NULL DEFAULT 'admin'",
      { transaction: t }
    );
    console.log("✅ admins.role column added");
  } catch (err) {
    const msg = String(err?.message || "");
    const errno = err?.original?.errno || err?.parent?.errno;

    if (errno === 1060 || msg.toLowerCase().includes("duplicate column")) {
      console.log("ℹ️ admins.role already exists");
      return;
    }

    throw err;
  }
}

async function seedAdmin(t) {
  const emailRaw = process.env.SEED_ADMIN_EMAIL;
  const password = process.env.SEED_ADMIN_PASSWORD;

  if (!emailRaw || !password) {
    console.log("⚠️ SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD missing. Skipping admin seed.");
    return;
  }

  const email = String(emailRaw).trim().toLowerCase();

  // ✅ ensure role column exists
  await ensureAdminsRoleColumn(t);

  const exists = await Admin.findOne({ where: { email }, transaction: t });

  if (exists) {
    // ✅ Fix missing/invalid role only (do NOT overwrite password)
    const role = String(exists.role || "").trim();
    if (role !== "admin" && role !== "user") {
      await exists.update({ role: "admin" }, { transaction: t });
      console.log("✅ Admin role fixed -> admin:", email);
    } else {
      console.log("ℹ️ Admin already exists. Skipping admin seed.");
    }
    return;
  }

  const passwordHash = await hashPassword(password);
  await Admin.create({ email, passwordHash, role: "admin" }, { transaction: t });
  console.log("✅ Admin seeded:", email);
}

/**
 * Optional cleanup for previously seeded garbled strings.
 * Safe: deletes only if name matches known bad patterns.
 * You can disable this by setting CLEANUP_BAD_SEED=false
 */
async function cleanupBadCraftCategories(t) {
  const enabled = String(process.env.CLEANUP_BAD_SEED || "true").toLowerCase() === "true";
  if (!enabled) return;

  // Known bad values from old seed (encoding issues)
  const badNames = [
    "U+U,O\u0015O'",
    "U+O\u00130\u0015O\u0013",
    'O3O"O\u0015U\u007f',
    'U\u007fU\u0010O\u0013O"O\u0015O\u007fUS',
    "O-O_O\u0015O_",
  ];

  try {
    const deleted = await CraftCategory.destroy({
      where: { name: badNames },
      transaction: t,
    });

    if (deleted > 0) {
      console.log(`🧹 Removed ${deleted} bad craft categories (old seed).`);
    }
  } catch (err) {
    // If the DB has constraints, we don't want to fail seed because of cleanup
    console.log("ℹ️ Cleanup skipped (maybe FK constraints).");
  }
}

/**
 * Seed Craft Categories
 * - Use stable English slugs to avoid encoding/slugify inconsistencies.
 * - Arabic names for UI.
 */
async function seedCraftCategories(t) {
  // 🟢 Feel free to adjust prices/names
  const crafts = [
    { name: "كهربائي", slug: "electrician", basePrice: 250 },
    { name: "سباك", slug: "plumber", basePrice: 200 },
    { name: "نجار", slug: "carpenter", basePrice: 200 },
    { name: "نقاش", slug: "painter", basePrice: 200 },
    { name: "حداد", slug: "blacksmith", basePrice: 200 },
  ];

  // optional: remove old junk seed rows if they exist
  await cleanupBadCraftCategories(t);

  for (const c of crafts) {
    const existing = await CraftCategory.findOne({
      where: { slug: c.slug },
      transaction: t,
    });

    if (existing) {
      // Keep it idempotent but fix wrong fields if needed
      const updates = {};
      if (String(existing.name || "").trim() !== String(c.name).trim()) updates.name = c.name;
      if (Number(existing.basePrice || 0) !== Number(c.basePrice)) updates.basePrice = c.basePrice;

      if (Object.keys(updates).length) {
        await existing.update(updates, { transaction: t });
        console.log("🔧 CraftCategory updated:", c.slug);
      }
      continue;
    }

    await CraftCategory.upsert(
      { name: c.name, slug: c.slug, basePrice: c.basePrice },
      { transaction: t }
    );
  }

  console.log("✅ Craft categories seed checked.");
}

/**
 * Service Categories seed (Arabic + slug via simple mapping)
 * - Uses stable slugs too
 */
async function seedServiceCategories(t) {
  const categories = [
    { name: "مطاعم", slug: "restaurants" },
    { name: "صيدليات", slug: "pharmacies" },
    { name: "سوبر ماركت", slug: "supermarkets" },
  ];

  for (const c of categories) {
    const existing = await ServiceCategory.findOne({
      where: { slug: c.slug },
      transaction: t,
    });

    if (existing) {
      const updates = {};
      if (String(existing.name || "").trim() !== String(c.name).trim()) updates.name = c.name;
      if (Object.keys(updates).length) {
        await existing.update(updates, { transaction: t });
        console.log("🔧 ServiceCategory updated:", c.slug);
      }
      continue;
    }

    await ServiceCategory.upsert({ name: c.name, slug: c.slug }, { transaction: t });
  }

  console.log("✅ Service categories seed checked.");
}

async function runAutoSeed() {
  // safety gates
  if (isProduction()) return; // never seed in production
  if (!isAutoSeedEnabled()) return;

  console.log("🟡 AUTO_SEED is enabled. Running seed...");

  const t = await sequelize.transaction();
  try {
    await seedAdmin(t);
    await seedCraftCategories(t);
    await seedServiceCategories(t);

    await t.commit();
    console.log("🟢 Seed done (or already satisfied).");
  } catch (err) {
    await t.rollback();
    console.error("🔴 Seed failed:", err?.message || err);
    throw err;
  }
}

module.exports = { runAutoSeed };
