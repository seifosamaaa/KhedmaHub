const {
  ServiceRequest,
  Client,
  ClientReview,
  Notification,
} = require("../../../models");
const { Op } = require("sequelize");

const REQUEST_ATTRS = [
  "id",
  "clientId",
  "providerId",
  "note",
  "status",
  "price",
  "createdAt",
  "updatedAt",
  "acceptedAt",
  "rejectedAt",
  "cancelledAt",
  "providerCompletedAt",
  "clientConfirmedAt",
  "completedAt",
  "priceOfferStatus",
  "priceOfferAt",
  "priceOfferRespondedAt",
];

const AUTO_CONFIRM_HOURS = 48;

async function autoConfirmExpiredRequests(providerId) {
  const cutoff = new Date(Date.now() - AUTO_CONFIRM_HOURS * 60 * 60 * 1000);
  await ServiceRequest.update(
    {
      status: "completed",
      clientConfirmedAt: new Date(),
      completedAt: new Date(),
    },
    {
      where: {
        providerId,
        status: "awaiting_client_confirmation",
        providerCompletedAt: { [Op.lte]: cutoff },
      },
    },
  );
}

async function notifyClient(clientId, payload) {
  if (!clientId) return;
  const meta = payload.meta ? JSON.stringify(payload.meta) : null;
  await Notification.create({
    userType: "client",
    userId: Number(clientId),
    title: payload.title,
    body: payload.body || null,
    type: payload.type || null,
    meta,
  });
}

function safeClientForProvider(requestStatus, client) {
  if (!client) return null;

  return {
    id: client.id,
    name: client.name,
    area: client.area,
    address: client.address,
    // رقم العميل يظهر للصنايعي فقط بعد قبول الطلب
    phone:
      requestStatus === "accepted" ||
      requestStatus === "awaiting_client_confirmation" ||
      requestStatus === "completed"
        ? client.phone
        : null,
    ratingAvg: client.ratingAvg ?? 0,
    ratingCount: client.ratingCount ?? 0,
  };
}

exports.listMyRequests = async (req, res) => {
  const providerId = req.auth.sub;
  const { status } = req.query;
  await autoConfirmExpiredRequests(providerId);

  const where = { providerId };
  if (status) where.status = String(status);

  const items = await ServiceRequest.findAll({
    where,
    attributes: REQUEST_ATTRS,
    order: [["id", "DESC"]],
    include: [
      {
        model: Client,
        attributes: [
          "id",
          "name",
          "phone",
          "area",
          "address",
          "ratingAvg",
          "ratingCount",
        ],
      },
    ],
  });

  const safe = items.map((r) => {
    const rr = r.toJSON();
    return {
      ...rr,
      Client: safeClientForProvider(rr.status, rr.Client),
    };
  });

  res.json({ items: safe });
};

exports.accept = async (req, res) => {
  const providerId = req.auth.sub;
  const id = Number(req.params.id);
  const price = Number(req.body?.price);

  if (!price || price < 0) {
    return res.status(400).json({ message: "price is required" });
  }

  const item = await ServiceRequest.findOne({
    where: { id, providerId },
    attributes: REQUEST_ATTRS,
  });

  if (!item) return res.status(404).json({ message: "Request not found" });

  // لا نسمح بعرض سعر إلا لو الطلب لسه pending
  if (item.status !== "pending") {
    return res.status(400).json({ message: "Request cannot be priced now" });
  }

  item.price = price;
  item.priceOfferStatus = "pending";
  item.priceOfferAt = new Date();
  item.priceOfferRespondedAt = null;
  await item.save();

  await notifyClient(item.clientId, {
    title: "عرض سعر جديد",
    body: `الصنايعي أرسل عرض سعر (${price} ج.م) للطلب رقم ${id}. افتح التطبيق للموافقة أو الرفض.`,
    type: "price_offered",
    meta: { requestId: id, price },
  });

  res.json({ item });
};


exports.reject = async (req, res) => {
  const providerId = req.auth.sub;
  const id = Number(req.params.id);

  const item = await ServiceRequest.findOne({
    where: { id, providerId },
    attributes: REQUEST_ATTRS,
    include: [
      {
        model: Client,
        attributes: [
          "id",
          "name",
          "phone",
          "area",
          "address",
          "ratingAvg",
          "ratingCount",
        ],
      },
    ],
  });

  if (!item) return res.status(404).json({ message: "Request not found" });

  if (item.status !== "pending") {
    return res.status(400).json({ message: "Request already processed" });
  }

  item.status = "rejected";
  item.rejectedAt = new Date();
  item.acceptedAt = null; // safety
  await item.save();

  await notifyClient(item.clientId, {
    title: "تم رفض طلبك",
    body: `تم رفض الطلب رقم ${id}.`,
    type: "request_rejected",
    meta: { requestId: id },
  });

  const rr = item.toJSON();
  rr.Client = safeClientForProvider(rr.status, rr.Client);

  res.json({ message: "Rejected", item: rr });
};

exports.complete = async (req, res) => {
  const providerId = req.auth.sub;
  const id = Number(req.params.id);
  const { rating, comment } = req.body || {};

  const score = Number(rating);
  if (!score || Number.isNaN(score) || score < 1 || score > 5) {
    return res.status(400).json({ message: "rating must be between 1 and 5" });
  }

  const item = await ServiceRequest.findOne({
    where: { id, providerId },
    attributes: REQUEST_ATTRS,
    include: [
      {
        model: Client,
        attributes: [
          "id",
          "name",
          "phone",
          "area",
          "address",
          "ratingAvg",
          "ratingCount",
        ],
      },
    ],
  });

  if (!item) return res.status(404).json({ message: "Request not found" });

  if (item.status !== "accepted") {
    return res.status(400).json({ message: "Request is not accepted" });
  }

  const existing = await ClientReview.findOne({ where: { requestId: id } });
  if (existing)
    return res.status(409).json({ message: "Request already rated" });

  const client = item.Client;
  if (!client) return res.status(404).json({ message: "Client not found" });

  const review = await ClientReview.create({
    providerId,
    clientId: item.clientId,
    requestId: id,
    rating: score,
    comment: comment ? String(comment).trim() : null,
  });

  const count = Number(client.ratingCount || 0);
  const avg = Number(client.ratingAvg || 0);
  const newCount = count + 1;
  const newAvg = (avg * count + score) / newCount;

  client.ratingCount = newCount;
  client.ratingAvg = Number(newAvg.toFixed(2));
  await client.save();

  item.status = "awaiting_client_confirmation";
  item.providerCompletedAt = new Date();
  await item.save();

  await notifyClient(item.clientId, {
    title: "تم تنفيذ الخدمة",
    body: `تم تنفيذ الطلب رقم ${id}. يرجى التأكيد والتقييم.`,
    type: "request_completed_by_provider",
    meta: { requestId: id },
  });

  const rr = item.toJSON();
  rr.Client = safeClientForProvider(rr.status, rr.Client);

  res.json({
    ok: true,
    reviewId: review.id,
    client: {
      ratingAvg: client.ratingAvg,
      ratingCount: client.ratingCount,
    },
    item: rr,
  });
};
