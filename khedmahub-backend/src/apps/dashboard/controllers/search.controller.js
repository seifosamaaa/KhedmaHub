/**
 * Unified dashboard search (one request per keystroke — no per-resource fan-out
 * from the frontend).
 *
 * GET /api/dashboard/search?q=<term>&limit=<1..8>[&type=<resource>]
 *
 * - Auth required; role-restricted sections (Users) are returned to admins only.
 * - `type` narrows the search to a single resource (context-aware header search
 *   on resource pages). Allowed: client / provider / order / service / craft /
 *   serviceCategory / user. Unknown values are rejected; `type=user` requires
 *   the admin role (403 otherwise).
 * - All matching is parameterized Sequelize LIKE on existing columns; no raw SQL.
 * - Only safe, non-sensitive fields are returned (no password hashes, no notes
 *   beyond the order title, no internal data).
 * - Reviews are NOT searchable here: no existing list/search endpoint exposes
 *   reviews independently (they are shown inside provider/request views).
 */
const { Op } = require("sequelize");
const {
  Admin,
  Client,
  CraftCategory,
  Provider,
  PublicService,
  ServiceCategory,
  ServiceRequest,
} = require("../../../models");

const MAX_QUERY_LENGTH = 60;
const MIN_GROUP_LIMIT = 1;
const MAX_GROUP_LIMIT = 8;
const DEFAULT_GROUP_LIMIT = 5;

/** Allowlist of searchable resource groups (mirrors the group `type` values). */
const SEARCH_TYPES = new Set([
  "client",
  "provider",
  "order",
  "service",
  "craft",
  "serviceCategory",
  "user",
]);

const like = (v) => ({ [Op.like]: `%${v}%` });

/** Keeps only plain, display-safe fields from a model row. */
function pick(row, fields) {
  const out = { id: row.id };
  for (const f of fields) {
    const v = row[f];
    if (v !== null && v !== undefined && String(v).trim() !== "") out[f] = v;
  }
  return out;
}

exports.globalSearch = async (req, res) => {
  const query = String(req.query.q ?? "").trim().slice(0, MAX_QUERY_LENGTH);
  if (!query) {
    return res.status(400).json({ message: "Search term (q) is required" });
  }

  const limit = Math.min(
    Math.max(parseInt(req.query.limit || String(DEFAULT_GROUP_LIMIT), 10) || DEFAULT_GROUP_LIMIT, MIN_GROUP_LIMIT),
    MAX_GROUP_LIMIT
  );

  // Context-aware narrowing: resource pages pass `type` to search only within
  // that resource. Unknown values are rejected (allowlist, never a DB query).
  const type = String(req.query.type || "").trim();
  if (type && !SEARCH_TYPES.has(type)) {
    return res.status(400).json({ message: "Invalid search type" });
  }
  // Users is an admin-only surface in the dashboard; enforce it here too.
  if (type === "user" && String(req.auth?.role || "") !== "admin") {
    return res.status(403).json({ message: "Users search is admin-only" });
  }
  const wants = (t) => !type || type === t;

  // Numeric terms also match record ids.
  const numericId = /^\d+$/.test(query) ? Number(query) : null;
  const role = String(req.auth?.role || "");
  const groups = [];

  // ---- Clients -------------------------------------------------------------
  if (wants("client")) {
    const clientWhere = numericId
      ? { [Op.or]: [{ id: numericId }, { name: like(query) }, { phone: like(query) }, { area: like(query) }] }
      : { [Op.or]: [{ name: like(query) }, { phone: like(query) }, { area: like(query) }] };
    const clients = await Client.findAll({
      where: clientWhere,
      limit,
      order: [["id", "DESC"]],
      attributes: ["id", "name", "phone", "area"],
    });
    if (clients.length) {
      groups.push({
        type: "client",
        items: clients.map((c) => ({
          ...pick(c, ["name", "phone", "area"]),
          title: c.name,
          meta: [c.area, c.phone].filter(Boolean).join(" · "),
          nav: { path: "/clients", q: String(c.name || c.phone || "") },
        })),
      });
    }
  }

  // ---- Providers (craftsmen) ----------------------------------------------
  if (wants("provider")) {
    const providerWhere = numericId
      ? { [Op.or]: [{ id: numericId }, { name: like(query) }, { phone: like(query) }, { area: like(query) }] }
      : { [Op.or]: [{ name: like(query) }, { phone: like(query) }, { area: like(query) }] };
    const providers = await Provider.findAll({
      where: providerWhere,
      limit,
      order: [["id", "DESC"]],
      attributes: ["id", "name", "phone", "area", "status"],
    });
    if (providers.length) {
      groups.push({
        type: "provider",
        items: providers.map((p) => ({
          ...pick(p, ["name", "phone", "area", "status"]),
          title: p.name,
          // Status is delivered as its own field (rendered as a tag), so the
          // meta line stays area · phone without duplicating it.
          meta: [p.area, p.phone].filter(Boolean).join(" · "),
          nav: { path: "/providers/craftsmen-list", q: String(p.name || p.phone || "") },
        })),
      });
    }
  }

  // ---- Orders (service requests) ------------------------------------------
  if (wants("order")) {
    const orderWhere = numericId
      ? { [Op.or]: [{ id: numericId }, { note: like(query) }] }
      : { note: like(query) };
    const orders = await ServiceRequest.findAll({
      where: orderWhere,
      limit,
      order: [["id", "DESC"]],
      attributes: ["id", "status", "note", "price"],
      include: [
        { association: "Client", attributes: ["name", "phone"] },
        { association: "Provider", attributes: ["name", "phone"] },
      ],
    });
    if (orders.length) {
      groups.push({
        type: "order",
        items: orders.map((o) => ({
          id: o.id,
          title: `#${o.id}`,
          // Client/provider names are the safe identifying info; the raw note is
          // intentionally not echoed in search results.
          meta: [
            o.Client ? o.Client.name : "",
            o.Provider ? o.Provider.name : "",
            o.status ? String(o.status) : "",
          ].filter(Boolean).join(" · "),
          nav: { path: "/orders", q: String(o.id) },
        })),
      });
    }
  }

  // ---- Public services ------------------------------------------------------
  if (wants("service")) {
    const services = await PublicService.findAll({
      where: { [Op.or]: [{ name: like(query) }, { area: like(query) }] },
      limit,
      order: [["id", "DESC"]],
      attributes: ["id", "name", "area", "phone", "categoryId"],
    });
    if (services.length) {
      groups.push({
        type: "service",
        items: services.map((s) => ({
          ...pick(s, ["name", "area", "phone"]),
          title: s.name,
          meta: [s.area, s.phone].filter(Boolean).join(" · "),
          nav: { path: "/services/service-list", q: String(s.name || "") },
        })),
      });
    }
  }

  // ---- Craft categories ------------------------------------------------------
  if (wants("craft")) {
    const crafts = await CraftCategory.findAll({
      where: { [Op.or]: [{ name: like(query) }, { slug: like(query) }] },
      limit,
      order: [["id", "DESC"]],
      attributes: ["id", "name", "slug"],
    });
    if (crafts.length) {
      groups.push({
        type: "craft",
        items: crafts.map((c) => ({
          ...pick(c, ["name", "slug"]),
          title: c.name,
          meta: c.slug || "",
          // Craftsmen-categories page has a local q search (seeded from ?q=).
          nav: { path: "/providers/craftsmen", q: String(c.name || "") },
        })),
      });
    }
  }

  // ---- Service categories ----------------------------------------------------
  if (wants("serviceCategory")) {
    const serviceCats = await ServiceCategory.findAll({
      where: { [Op.or]: [{ name: like(query) }, { slug: like(query) }] },
      limit,
      order: [["id", "DESC"]],
      attributes: ["id", "name", "slug"],
    });
    if (serviceCats.length) {
      groups.push({
        type: "serviceCategory",
        items: serviceCats.map((c) => ({
          ...pick(c, ["name", "slug"]),
          title: c.name,
          meta: c.slug || "",
          // Catalog page has a local q search (seeded from ?q=).
          nav: { path: "/services/catalog", q: String(c.name || "") },
        })),
      });
    }
  }

  // ---- Dashboard users (admin-only section) ---------------------------------
  if (wants("user") && role === "admin") {
    const userWhere = numericId
      ? { [Op.or]: [{ id: numericId }, { email: like(query) }] }
      : { email: like(query) };
    const users = await Admin.findAll({
      where: userWhere,
      limit,
      order: [["id", "DESC"]],
      attributes: ["id", "email", "role"],
    });
    if (users.length) {
      groups.push({
        type: "user",
        items: users.map((u) => ({
          ...pick(u, ["email", "role"]),
          title: u.email,
          nav: { path: "/users", q: String(u.email || "") },
        })),
      });
    }
  }

  return res.json({ q: query, ...(type ? { type } : {}), groups });
};
