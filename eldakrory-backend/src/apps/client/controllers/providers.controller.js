const { Provider, ServiceRequest, CraftCategory, ProviderReview, Client } = require("../../../models");
const { Op } = require("sequelize");

const WINDOWS = ["morning", "afternoon", "evening"];

function parseDateOnly(raw) {
  if (!raw) return null;
  const parts = String(raw).split("-");
  if (parts.length !== 3) return null;
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

function toDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseRequestNote(raw) {
  if (!raw || typeof raw !== "string") return null;
  const t = raw.trim();
  if (!t.startsWith("{")) return null;
  try {
    const obj = JSON.parse(t);
    if (!obj || obj.__type !== "etqan_delivery_request_note") return null;
    return obj;
  } catch {
    return null;
  }
}

exports.getAvailability = async (req, res) => {
  const providerId = Number(req.params.id);
  if (!providerId) return res.status(400).json({ message: "Invalid provider id" });

  const provider = await Provider.findByPk(providerId, {
    attributes: ["id", "status", "isActive", "isBlocked"],
  });
  if (!provider || provider.status !== "active" || !provider.isActive || provider.isBlocked) {
    return res.status(404).json({ message: "Provider not found/active" });
  }

  const days = Math.min(Math.max(Number(req.query.days) || 14, 1), 30);
  const startDate = parseDateOnly(req.query.start) || new Date();
  const base = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());

  const requests = await ServiceRequest.findAll({
    where: {
      providerId,
      status: { [Op.in]: ["pending", "accepted", "awaiting_client_confirmation"] },
    },
    attributes: ["note", "status"],
  });

  const booked = new Map(); // dateKey -> Set(window)
  for (const r of requests) {
    const note = parseRequestNote(r.note);
    if (!note) continue;
    const day = String(note.scheduleDay || "").trim();
    const win = String(note.scheduleWindow || "").trim().toLowerCase();
    if (!day || !WINDOWS.includes(win)) continue;
    if (!booked.has(day)) booked.set(day, new Set());
    booked.get(day).add(win);
  }

  const items = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    const key = toDateKey(d);
    const set = booked.get(key) || new Set();
    items.push({
      date: key,
      windows: WINDOWS.map((w) => ({
        window: w,
        isBooked: set.has(w),
      })),
    });
  }

  res.json({ items });
};

exports.getProvider = async (req, res) => {
  const providerId = Number(req.params.id);
  if (!providerId) return res.status(400).json({ message: "Invalid provider id" });

  const provider = await Provider.findByPk(providerId, {
    attributes: [
      "id",
      "name",
      "area",
      "address",
      "workFrom",
      "workTo",
      "ratingAvg",
      "ratingCount",
      "craftCategoryId",
      "status",
      "isActive",
      "isBlocked",
    ],
    include: [{ model: CraftCategory, attributes: ["id", "name", "basePrice"] }],
  });

  if (!provider || provider.status !== "active" || !provider.isActive || provider.isBlocked) {
    return res.status(404).json({ message: "Provider not found/active" });
  }

  const item = provider.toJSON();
  res.json({
    item: {
      id: item.id,
      name: item.name,
      area: item.area,
      address: item.address,
      workFrom: item.workFrom,
      workTo: item.workTo,
      ratingAvg: item.ratingAvg,
      ratingCount: item.ratingCount,
      craftCategoryId: item.craftCategoryId,
      craftCategoryName: item.CraftCategory?.name || "",
      basePrice: item.CraftCategory?.basePrice ?? 0,
    },
  });
};

exports.listProviderReviews = async (req, res) => {
  const providerId = Number(req.params.id);
  if (!providerId) return res.status(400).json({ message: "Invalid provider id" });

  const items = await ProviderReview.findAll({
    where: { providerId },
    order: [["id", "DESC"]],
    include: [{ model: Client, attributes: ["id", "name"] }],
  });

  const safe = items.map((r) => {
    const rr = r.toJSON();
    return {
      id: rr.id,
      rating: rr.rating,
      comment: rr.comment,
      createdAt: rr.createdAt,
      client: rr.Client ? { id: rr.Client.id, name: rr.Client.name } : null,
    };
  });

  res.json({ items: safe });
};
