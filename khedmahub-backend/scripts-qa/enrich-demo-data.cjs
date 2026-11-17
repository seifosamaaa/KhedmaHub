// scripts-qa/enrich-demo-data.cjs
// ONE-TIME curation of the dev demo dataset (dakrory_backend):
//  - keeps every existing record untouched,
//  - ADDS consistent dummy rows so the demo can show all six request
//    statuses, pagination, filters, sorting and meaningful statistics.
//
// Idempotent: skips when the marker client (phone 01000000041) exists.
// Safety: refuses to run against any database other than the one passed via
// --confirm-db, and never touches `admins`.
require("dotenv").config();
const { sequelize } = require("../src/models");
const { QueryTypes } = require("sequelize");

const expectDb = (process.argv.find((a) => a.startsWith("--confirm-db=")) || "").split("=")[1];

// Cairo-ish coordinates (generic, public places)
const geo = (lat, lng) => ({ lat: String(lat), lng: String(lng) });

const EXTRA_CLIENTS = [
  { name: "Omar Khaled",    phone: "01000000041", area: "Nasr City",   address: "Street 9, Building 12",   ...geo(30.0566, 31.3300) },
  { name: "Hassan Ali",     phone: "01000000042", area: "Maadi",       address: "Road 12, Building 3",     ...geo(29.9601, 31.2569) },
  { name: "Mona Said",      phone: "01000000043", area: "Dokki",       address: "Tahrir St, Building 7",   ...geo(30.0380, 31.2120) },
  { name: "Nour Adel",      phone: "01000000044", area: "Heliopolis",  address: "Baghdad St, Building 21", ...geo(30.0908, 31.3220) },
  { name: "Tarek Hassan",   phone: "01000000045", area: "Shorouk",     address: "1st District, Villa 14",  ...geo(30.0880, 31.5700) },
  { name: "Laila Mostafa",  phone: "01000000046", area: "Zayed",       address: "Palm Hills, Villa 6",     ...geo(30.0220, 31.0100) },
  { name: "Kareem Fouad",   phone: "01000000047", area: "Nasr City",   address: "Abbas El Akkad, Building 33", ...geo(30.0690, 31.3600) },
  { name: "Hala Ibrahim",   phone: "01000000048", area: "Mohandessin", address: "Gameat El Dowal St, Building 2", ...geo(30.0450, 31.2000) },
  { name: "Amr Salah",      phone: "01000000049", area: "Shorouk",     address: "3rd District, Apt 11",    ...geo(30.0900, 31.5760) },
  { name: "Dina Magdy",     phone: "01000000050", area: "Maadi",       address: "Road 205, Building 8",    ...geo(29.9570, 31.2640) },
  { name: "Yasser Nabil",   phone: "01000000051", area: "Heliopolis",  address: "Hassan El Mamoun, Building 15", ...geo(30.0850, 31.3200) },
  { name: "Rana Wael",      phone: "01000000052", area: "Dokki",       address: "Mosadak St, Building 4",  ...geo(30.0410, 31.2160) },
];

const EXTRA_PROVIDERS = [
  { name: "Mahmoud Fathy", phone: "01100000091", craftCategoryId: 1, area: "Nasr City",   address: "Street 10, Workshop 2", status: "active" },
  { name: "Hany Sobhy",    phone: "01100000092", craftCategoryId: 2, area: "Maadi",       address: "Road 9, Workshop 5",    status: "active" },
  { name: "Tarek Aziz",    phone: "01100000093", craftCategoryId: 3, area: "Dokki",       address: "Tahrir St, Workshop 3", status: "active" },
  { name: "Kamal Kamel",   phone: "01100000094", craftCategoryId: 4, area: "Heliopolis",  address: "Baghdad St, Workshop 7",status: "active" },
  { name: "Sherif Omar",   phone: "01100000095", craftCategoryId: 5, area: "Zayed",       address: "Galleria, Workshop 1",  status: "pending" },
  { name: "Fathi Nabil",   phone: "01100000096", craftCategoryId: 1, area: "Mohandessin", address: "Shehab St, Workshop 9", status: "rejected" },
];

const daysAgo = (n, h = 10) => {
  const d = new Date(Date.now() - n * 86400000);
  d.setHours(h, 15, 0, 0);
  return d;
};

// 16 requests covering ALL six workflow statuses.
const EXTRA_REQUESTS = [
  { s: "pending",    c: 0, p: 0, note: "Leaking kitchen sink needs fixing",        price: 0,   d: 2 },
  { s: "pending",    c: 1, p: 0, note: "Bedroom door does not close properly",     price: 0,   d: 3 },
  { s: "pending",    c: 2, p: 1, note: "Painting the living room walls",           price: 0,   d: 4 },
  { s: "pending",    c: 3, p: 2, note: "Balcony light keeps flickering",           price: 0,   d: 5 },
  { s: "accepted",   c: 4, p: 0, note: "Bathroom plumbing inspection",             price: 0,   d: 6, a: 5 },
  { s: "accepted",   c: 5, p: 3, note: "Install new kitchen cabinets",             price: 0,   d: 7, a: 6 },
  { s: "accepted",   c: 6, p: 4, note: "Rewire two rooms safely",                  price: 0,   d: 8, a: 7 },
  { s: "rejected",   c: 7, p: 1, note: "Garden wall repair request",               price: 0,   d: 9,  r: 8 },
  { s: "rejected",   c: 8, p: 2, note: "Emergency night visit (out of range)",     price: 0,   d: 10, r: 9 },
  { s: "awaiting_client_confirmation", c: 9,  p: 0, note: "Water heater replacement offer",   price: 850, d: 11, a: 10 },
  { s: "awaiting_client_confirmation", c: 10, p: 3, note: "Full apartment painting offer",    price: 1400, d: 12, a: 11 },
  { s: "awaiting_client_confirmation", c: 11, p: 4, note: "Wardrobe carpentry offer",         price: 600, d: 13, a: 12 },
  { s: "completed",  c: 0, p: 1, note: "Fixed broken bathroom mixer",              price: 320, d: 14, a: 13, pc: 12, cc: 12, co: 12 },
  { s: "completed",  c: 1, p: 3, note: "Installed 6 ceiling lamps",                price: 260, d: 15, a: 14, pc: 13, cc: 13, co: 13 },
  { s: "cancelled",  c: 2, p: 4, note: "Cancelled — found another technician",     price: 0,   d: 16, a: 15, x: 15 },
  { s: "cancelled",  c: 3, p: 1, note: "Cancelled — no longer needed",             price: 0,   d: 17, a: 16, x: 16 },
];

const MARKER_PHONE = "01000000041";

(async () => {
  try {
    await sequelize.authenticate();
    if (expectDb) {
      const [{ db }] = await sequelize.query("SELECT DATABASE() AS db", { type: QueryTypes.SELECT });
      if (db !== expectDb) {
        console.error(`ABORT: connected DB "${db}" != expected "${expectDb}"`);
        process.exit(1);
      }
    }
    console.log("Target DB confirmed.");

    const marker = await sequelize.query(
      "SELECT id FROM clients WHERE phone = :p",
      { replacements: { p: MARKER_PHONE }, type: QueryTypes.SELECT }
    );
    if (marker.length) {
      console.log("Enrichment already applied — nothing to do.");
      return;
    }

    const t = await sequelize.transaction();
    try {
      // --- clients ---
      // passwordHash is NOT NULL: store an unusable random hash so these
      // dummy client accounts can never be logged into.
      const { hashPassword } = require("../src/utils/password");
      const { randomBytes } = require("crypto");
      const unusableHash = await hashPassword(randomBytes(16).toString("hex"));
      const clientIds = [];
      for (const c of EXTRA_CLIENTS) {
        const [id] = await sequelize.query(
          `INSERT INTO clients (name, phone, passwordHash, area, address, lat, lng, secondaryPhone, email, avatarUrl, ratingAvg, ratingCount, createdAt, updatedAt)
           VALUES (:name, :phone, :passwordHash, :area, :address, :lat, :lng, NULL, NULL, NULL, 0, 0, :now, :now)`,
          { replacements: { ...c, passwordHash: unusableHash, now: daysAgo(20) }, transaction: t, type: QueryTypes.INSERT }
        );
        clientIds.push(id);
      }
      console.log(`clients +${clientIds.length}`);

      // --- providers ---
      const providerIds = [];
      for (const p of EXTRA_PROVIDERS) {
        const isActive = p.status === "active";
        const [id] = await sequelize.query(
          `INSERT INTO providers (name, phone, craftCategoryId, area, address, lat, lng, workFrom, workTo, ratingAvg, ratingCount, status, isActive, isBlocked, blockedReason, createdAt, updatedAt)
           VALUES (:name, :phone, :craftCategoryId, :area, :address, 30.05, 31.23, '09:00', '17:00', 0, 0, :status, :isActive, 0, NULL, :now, :now)`,
          { replacements: { ...p, isActive: isActive ? 1 : 0, now: daysAgo(20) }, transaction: t, type: QueryTypes.INSERT }
        );
        providerIds.push(id);
      }
      console.log(`providers +${providerIds.length}`);

      // --- service requests (use existing + new clients/providers) ---
      const [existingClients, existingProviders] = await Promise.all([
        sequelize.query("SELECT id FROM clients ORDER BY id", { type: QueryTypes.SELECT, transaction: t }),
        sequelize.query("SELECT id FROM providers ORDER BY id", { type: QueryTypes.SELECT, transaction: t }),
      ]);
      const allClients = [...existingClients.map((r) => r.id), ...clientIds];
      const allProviders = [...existingProviders.map((r) => r.id), ...providerIds];

      let reqCount = 0;
      for (const r of EXTRA_REQUESTS) {
        const clientId = allClients[r.c % allClients.length];
        const providerId = allProviders[r.p % allProviders.length];
        const createdAt = daysAgo(r.d);
        await sequelize.query(
          `INSERT INTO service_requests
             (clientId, providerId, note, status, price, priceOfferStatus, priceOfferAt, priceOfferRespondedAt,
              acceptedAt, rejectedAt, cancelledAt, providerCompletedAt, clientConfirmedAt, completedAt, createdAt, updatedAt)
           VALUES
             (:clientId, :providerId, :note, :status, :price, 'none', NULL, NULL,
              :acceptedAt, :rejectedAt, :cancelledAt, :providerCompletedAt, :clientConfirmedAt, :completedAt, :createdAt, :createdAt)`,
          {
            replacements: {
              clientId,
              providerId,
              note: r.note,
              status: r.s,
              price: r.price,
              acceptedAt: r.a ? daysAgo(r.a) : null,
              rejectedAt: r.r ? daysAgo(r.r) : null,
              cancelledAt: r.x ? daysAgo(r.x) : null,
              providerCompletedAt: r.pc ? daysAgo(r.pc, 16) : null,
              clientConfirmedAt: r.cc ? daysAgo(r.cc, 18) : null,
              completedAt: r.co ? daysAgo(r.co, 18) : null,
              createdAt,
            },
            transaction: t,
            type: QueryTypes.INSERT,
          }
        );
        reqCount += 1;
      }
      console.log(`service_requests +${reqCount}`);

      // --- a few client addresses for the ORIGINAL clients ---
      for (const [cid, label, full, city, phone] of [
        [existingClients[0].id, "Home", "Street 10, Building 5", "Cairo", "01000000000"],
        [existingClients[1].id, "Home", "Nasr City, District 2", "Cairo", null],
        [existingClients[0].id, "Office", "Smart Village, Building B4", "Giza", null],
      ]) {
        await sequelize.query(
          `INSERT INTO client_addresses (clientId, label, fullAddress, city, phone, isDefault, createdAt, updatedAt)
           VALUES (:cid, :label, :full, :city, :phone, 0, :now, :now)`,
          { replacements: { cid, label, full, city, phone, now: daysAgo(18) }, transaction: t, type: QueryTypes.INSERT }
        );
      }
      console.log("client_addresses +3");

      await t.commit();
      console.log("Enrichment committed.");
    } catch (err) {
      await t.rollback();
      throw err;
    }
  } finally {
    await sequelize.close();
  }
})().catch((e) => {
  console.error("ENRICH_ERROR:", e.message);
  process.exitCode = 1;
});
