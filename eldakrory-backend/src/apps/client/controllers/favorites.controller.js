const { ClientFavorite, Provider, CraftCategory, ServiceRequest, sequelize } = require("../../../models");

function buildItem(kind, targetId, title, subtitle, usageCount) {
  return {
    id: `${kind}:${targetId}`,
    kind,
    targetId,
    title,
    subtitle,
    usageCount: usageCount || 0,
  };
}

async function getProviderUsageCounts(clientId) {
  const rows = await ServiceRequest.findAll({
    where: { clientId },
    attributes: ["providerId", [sequelize.fn("COUNT", sequelize.col("id")), "count"]],
    group: ["providerId"],
    raw: true,
  });

  const map = new Map();
  for (const row of rows) {
    const id = Number(row.providerId || 0);
    const count = Number(row.count || 0);
    if (id > 0) map.set(id, count);
  }
  return map;
}

async function buildFavorites(clientId) {
  const favorites = await ClientFavorite.findAll({
    where: { clientId },
    raw: true,
  });

  const providerFavs = favorites.filter((f) => f.kind === "provider");
  const categoryFavs = favorites.filter((f) => f.kind === "category");

  const providerUsage = await getProviderUsageCounts(clientId);

  const pinned = [];

  if (providerFavs.length) {
    const providerIds = providerFavs.map((f) => f.targetId);
    const providers = await Provider.findAll({
      where: { id: providerIds },
      attributes: ["id", "name", "area", "craftCategoryId"],
      include: [{ model: CraftCategory, attributes: ["id", "name"] }],
    });

    const providerById = new Map(providers.map((p) => [p.id, p]));
    for (const fav of providerFavs) {
      const p = providerById.get(fav.targetId);
      if (!p) continue;
      const catName = p.CraftCategory?.name || "";
      const area = p.area || "";
      const subtitle = [catName, area].filter(Boolean).join(" • ");
      pinned.push(buildItem("provider", p.id, p.name, subtitle, providerUsage.get(p.id) || 0));
    }
  }

  if (categoryFavs.length) {
    const ids = categoryFavs.map((f) => f.targetId);
    const categories = await CraftCategory.findAll({
      where: { id: ids },
      attributes: ["id", "name"],
    });
    const catById = new Map(categories.map((c) => [c.id, c]));
    for (const fav of categoryFavs) {
      const c = catById.get(fav.targetId);
      if (!c) continue;
      pinned.push(buildItem("category", c.id, c.name, "تصنيف", 0));
    }
  }

  // Suggested providers based on repeated requests (count >= 2)
  const suggested = [];
  const pinnedProviderIds = new Set(providerFavs.map((f) => f.targetId));
  const suggestionIds = [...providerUsage.entries()]
    .filter(([id, count]) => count >= 2 && !pinnedProviderIds.has(id))
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);

  if (suggestionIds.length) {
    const providers = await Provider.findAll({
      where: { id: suggestionIds },
      attributes: ["id", "name", "area", "craftCategoryId"],
      include: [{ model: CraftCategory, attributes: ["id", "name"] }],
    });
    const providerById = new Map(providers.map((p) => [p.id, p]));
    for (const pid of suggestionIds) {
      const p = providerById.get(pid);
      if (!p) continue;
      const catName = p.CraftCategory?.name || "";
      const area = p.area || "";
      const subtitle = [catName, area].filter(Boolean).join(" • ");
      suggested.push(buildItem("provider", p.id, p.name, subtitle, providerUsage.get(p.id) || 0));
    }
  }

  return { pinned, suggested };
}

exports.list = async (req, res) => {
  const clientId = req.auth.sub;
  const data = await buildFavorites(clientId);
  res.json(data);
};

exports.toggle = async (req, res) => {
  const clientId = req.auth.sub;
  const { kind, targetId } = req.body || {};

  if (!kind || !targetId) {
    return res.status(400).json({ message: "kind and targetId are required" });
  }

  const target = Number(targetId);
  if (!target || Number.isNaN(target)) {
    return res.status(400).json({ message: "targetId must be a number" });
  }

  const existing = await ClientFavorite.findOne({
    where: { clientId, kind, targetId: target },
  });

  if (existing) {
    await existing.destroy();
  } else {
    await ClientFavorite.create({ clientId, kind, targetId: target });
  }

  const data = await buildFavorites(clientId);
  res.json(data);
};
