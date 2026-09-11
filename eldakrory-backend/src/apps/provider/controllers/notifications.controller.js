const { Notification } = require("../../../models");

function parseMeta(raw) {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function serialize(n) {
  const r = n.toJSON();
  return {
    id: r.id,
    title: r.title,
    body: r.body,
    type: r.type,
    meta: parseMeta(r.meta),
    readAt: r.readAt,
    createdAt: r.createdAt,
  };
}

exports.list = async (req, res) => {
  const providerId = req.auth.sub;
  const items = await Notification.findAll({
    where: { userType: "provider", userId: providerId },
    order: [["id", "DESC"]],
  });
  res.json({ items: items.map(serialize) });
};

exports.markRead = async (req, res) => {
  const providerId = req.auth.sub;
  const id = Number(req.params.id);

  const item = await Notification.findOne({
    where: { id, userType: "provider", userId: providerId },
  });

  if (!item) return res.status(404).json({ message: "Notification not found" });

  if (!item.readAt) {
    item.readAt = new Date();
    await item.save();
  }

  res.json({ item: serialize(item) });
};
