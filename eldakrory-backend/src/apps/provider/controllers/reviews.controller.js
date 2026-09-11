const { ClientReview, ProviderReview, Provider, Client } = require("../../../models");

exports.listClientReviews = async (req, res) => {
  const clientId = Number(req.params.id);
  if (!clientId) return res.status(400).json({ message: "Invalid client id" });

  const items = await ClientReview.findAll({
    where: { clientId },
    order: [["id", "DESC"]],
    include: [{ model: Provider, attributes: ["id", "name"] }],
  });

  const safe = items.map((r) => {
    const rr = r.toJSON();
    return {
      id: rr.id,
      rating: rr.rating,
      comment: rr.comment,
      createdAt: rr.createdAt,
      provider: rr.Provider ? { id: rr.Provider.id, name: rr.Provider.name } : null,
    };
  });

  res.json({ items: safe });
};

exports.listMyReviews = async (req, res) => {
  const providerId = req.auth.sub;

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
