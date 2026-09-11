const {
  ServiceRequest,
  Provider,
  CraftCategory,
  ProviderReview,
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

function extractClientNote(raw) {
  const t = String(raw || "").trim();
  if (!t) return "";
  if (!t.startsWith("{")) return t;
  try {
    const obj = JSON.parse(t);
    if (!obj || obj.__type !== "etqan_delivery_request_note") return "";
    return String(obj.clientNote || "").trim();
  } catch (_) {
    return "";
  }
}

async function autoConfirmExpiredRequests(clientId) {
  const cutoff = new Date(Date.now() - AUTO_CONFIRM_HOURS * 60 * 60 * 1000);
  await ServiceRequest.update(
    {
      status: "completed",
      clientConfirmedAt: new Date(),
      completedAt: new Date(),
    },
    {
      where: {
        clientId,
        status: "awaiting_client_confirmation",
        providerCompletedAt: { [Op.lte]: cutoff },
      },
    },
  );
}

async function notifyProvider(providerId, payload) {
  if (!providerId) return;
  const meta = payload.meta ? JSON.stringify(payload.meta) : null;
  await Notification.create({
    userType: "provider",
    userId: Number(providerId),
    title: payload.title,
    body: payload.body || null,
    type: payload.type || null,
    meta,
  });
}

exports.createRequest = async (req, res) => {
  const clientId = req.auth.sub;
  const { providerId, note } = req.body;

  if (!providerId) {
    return res.status(400).json({ message: "providerId is required" });
  }

  const noteText = String(note || "").trim();
  if (!noteText) {
    return res.status(400).json({ message: "note is required" });
  }
  const clientNote = extractClientNote(noteText);
  if (!clientNote) {
    return res.status(400).json({ message: "client note is required" });
  }

  const provider = await Provider.findByPk(Number(providerId));
  if (
    !provider ||
    provider.status !== "active" ||
    !provider.isActive ||
    provider.isBlocked
  ) {
    return res.status(404).json({ message: "Provider not found/active" });
  }

  // منع تكرار pending لنفس الصنايعي
  const exists = await ServiceRequest.findOne({
    where: {
      clientId,
      providerId: Number(providerId),
      status: "pending",
    },
  });

  if (exists) {
    return res
      .status(409)
      .json({
        message: "You already have a pending request for this provider",
      });
  }

  const craft = await CraftCategory.findByPk(provider.craftCategoryId, {
    attributes: ["id", "basePrice"],
  });
  const price = Number(craft?.basePrice || 0);

  const item = await ServiceRequest.create({
    clientId,
    providerId: Number(providerId),
    note: noteText,
    status: "pending",
    price,
  });

  res.status(201).json({ item });
};

exports.listMyRequests = async (req, res) => {
  const clientId = req.auth.sub;
  await autoConfirmExpiredRequests(clientId);

  const items = await ServiceRequest.findAll({
    where: { clientId },
    attributes: REQUEST_ATTRS,
    order: [["id", "DESC"]],
    include: [
      {
        model: Provider,
        attributes: [
          "id",
          "name",
          "phone",
          "area",
          "address",
          "workFrom",
          "workTo",
          "craftCategoryId",
        ],
        include: [{ model: CraftCategory, attributes: ["id", "name", "slug"] }],
      },
    ],
  });

  // Phone يظهر فقط لو accepted
  const safe = items.map((r) => {
    const rr = r.toJSON();
    const p = rr.Provider;

    const canShowPhone =
      rr.status === "accepted" ||
      rr.status === "awaiting_client_confirmation" ||
      rr.status === "completed";
    return {
      ...rr,
      Provider: p
        ? {
            id: p.id,
            name: p.name,
            area: p.area,
            address: p.address,
            workFrom: p.workFrom,
            workTo: p.workTo,
            craftCategoryId: p.craftCategoryId,
            CraftCategory: p.CraftCategory || null,
            phone: canShowPhone ? p.phone : null,
          }
        : null,
    };
  });

  res.json({ items: safe });
};

exports.getRequestDetails = async (req, res) => {
  const clientId = req.auth.sub;
  const id = Number(req.params.id);
  await autoConfirmExpiredRequests(clientId);

  const item = await ServiceRequest.findOne({
    where: { id, clientId },
    attributes: REQUEST_ATTRS,
  });

  if (!item) return res.status(404).json({ message: "Request not found" });

  const provider = await Provider.findByPk(item.providerId, {
    attributes: [
      "id",
      "name",
      "phone",
      "area",
      "address",
      "workFrom",
      "workTo",
      "craftCategoryId",
    ],
    include: [{ model: CraftCategory, attributes: ["id", "name", "slug"] }],
  });

  // Phone يظهر فقط بعد accepted
  const canShowPhone =
    item.status === "accepted" ||
    item.status === "awaiting_client_confirmation" ||
    item.status === "completed";
  const providerSafe = provider
    ? {
        id: provider.id,
        name: provider.name,
        area: provider.area,
        address: provider.address,
        workFrom: provider.workFrom,
        workTo: provider.workTo,
        craftCategoryId: provider.craftCategoryId,
        CraftCategory: provider.CraftCategory || null,
        phone: canShowPhone ? provider.phone : null,
      }
    : null;

  res.json({ item, provider: providerSafe });
};

exports.rateRequest = async (req, res) => {
  const clientId = req.auth.sub;
  const id = Number(req.params.id);
  const { rating, comment } = req.body || {};

  const score = Number(rating);
  if (!score || Number.isNaN(score) || score < 1 || score > 5) {
    return res.status(400).json({ message: "rating must be between 1 and 5" });
  }

  const item = await ServiceRequest.findOne({
    where: { id, clientId },
    attributes: REQUEST_ATTRS,
  });

  if (!item) return res.status(404).json({ message: "Request not found" });

  if (
    item.status !== "awaiting_client_confirmation" &&
    item.status !== "completed"
  ) {
    return res.status(400).json({ message: "Request is not ready for rating" });
  }

  const existing = await ProviderReview.findOne({ where: { requestId: id } });
  if (existing)
    return res.status(409).json({ message: "Request already rated" });

  const provider = await Provider.findByPk(item.providerId);
  if (!provider) return res.status(404).json({ message: "Provider not found" });

  const review = await ProviderReview.create({
    providerId: item.providerId,
    clientId,
    requestId: id,
    rating: score,
    comment: comment ? String(comment).trim() : null,
  });

  const count = Number(provider.ratingCount || 0);
  const avg = Number(provider.ratingAvg || 0);
  const newCount = count + 1;
  const newAvg = (avg * count + score) / newCount;

  provider.ratingCount = newCount;
  provider.ratingAvg = Number(newAvg.toFixed(2));
  await provider.save();

  if (item.status !== "completed") {
    item.status = "completed";
    item.completedAt = new Date();
    item.clientConfirmedAt = new Date();
    await item.save();
  }

  await notifyProvider(item.providerId, {
    title: "تم تقييمك",
    body: `تم تقييم الطلب رقم ${id} بتقييم ${score}/5.`,
    type: "request_rated",
    meta: { requestId: id, rating: score },
  });

  res.json({
    ok: true,
    reviewId: review.id,
    provider: {
      ratingAvg: provider.ratingAvg,
      ratingCount: provider.ratingCount,
    },
    item,
  });
};

exports.confirmCompletion = async (req, res) => {
  const clientId = req.auth.sub;
  const id = Number(req.params.id);

  const item = await ServiceRequest.findOne({
    where: { id, clientId },
    attributes: REQUEST_ATTRS,
  });

  if (!item) return res.status(404).json({ message: "Request not found" });

  if (item.status === "completed") {
    return res.json({ item });
  }

  if (item.status !== "awaiting_client_confirmation") {
    return res
      .status(400)
      .json({ message: "Request is not awaiting confirmation" });
  }

  item.status = "completed";
  item.clientConfirmedAt = new Date();
  item.completedAt = new Date();
  await item.save();

  await notifyProvider(item.providerId, {
    title: "تم تأكيد اكتمال الخدمة",
    body: `قام العميل بتأكيد اكتمال الطلب رقم ${id}.`,
    type: "request_confirmed",
    meta: { requestId: id },
  });

  res.json({ item });
};

exports.cancelRequest = async (req, res) => {
  const clientId = req.auth.sub;
  const id = Number(req.params.id);

  const item = await ServiceRequest.findOne({
    where: { id, clientId },
    attributes: REQUEST_ATTRS,
  });

  if (!item) return res.status(404).json({ message: "Request not found" });

  if (item.status === "cancelled") {
    return res.json({ item });
  }

  if (item.status !== "pending" && item.status !== "accepted") {
    return res.status(400).json({ message: "Request cannot be cancelled" });
  }

  item.status = "cancelled";
  item.cancelledAt = new Date();

  // ✅ لو كان فيه عرض سعر pending، نقفله عشان الـ UI مايفضلش “بانتظار…”
  const offerStatus = String(item.priceOfferStatus || "none").toLowerCase().trim();
  if (offerStatus === "pending") {
    item.priceOfferStatus = "rejected";
    item.priceOfferRespondedAt = new Date();
  }

  await item.save();

  await notifyProvider(item.providerId, {
    title: "تم إلغاء الطلب",
    body: `قام العميل بإلغاء الطلب رقم ${id}.`,
    type: "request_cancelled",
    meta: { requestId: id },
  });

  res.json({ item });
};

exports.acceptPriceOffer = async (req, res) => {
  const clientId = req.auth.sub;
  const id = Number(req.params.id);

  const item = await ServiceRequest.findOne({
    where: { id, clientId },
    attributes: REQUEST_ATTRS,
  });

  if (!item) return res.status(404).json({ message: "Request not found" });

  // لازم يكون فيه عرض سعر Pending فقط
  if (String(item.priceOfferStatus || "").toLowerCase() !== "pending") {
    return res.status(400).json({ message: "No pending price offer to accept" });
  }

  // ممنوع لو الطلب اتقفل
  const s = String(item.status || "").toLowerCase();
  if (s === "cancelled" || s === "completed") {
    return res.status(400).json({ message: "Request is not eligible for price acceptance" });
  }

  item.status = "accepted"; // نثبتها accepted سواء كانت pending أو accepted
  if (!item.acceptedAt) item.acceptedAt = new Date();

  item.priceOfferStatus = "accepted";
  item.priceOfferRespondedAt = new Date();

  await item.save();

  await notifyProvider(item.providerId, {
    title: "تمت الموافقة على السعر",
    body: `وافق العميل على عرض السعر للطلب رقم ${id}. يمكنك التواصل الآن.`,
    type: "price_accepted",
    meta: { requestId: id, price: item.price },
  });

  res.json({ item });
};


exports.rejectPriceOffer = async (req, res) => {
  const clientId = req.auth.sub;
  const id = Number(req.params.id);

  const item = await ServiceRequest.findOne({
    where: { id, clientId },
    attributes: REQUEST_ATTRS,
  });

  if (!item) return res.status(404).json({ message: "Request not found" });

  if (String(item.priceOfferStatus || "").toLowerCase() !== "pending") {
    return res.status(400).json({ message: "No pending price offer to reject" });
  }

  const s = String(item.status || "").toLowerCase();
  if (s === "completed") {
    return res.status(400).json({ message: "Completed request cannot be rejected" });
  }

  item.status = "cancelled";
  item.cancelledAt = new Date();

  item.priceOfferStatus = "rejected";
  item.priceOfferRespondedAt = new Date();

  await item.save();

  await notifyProvider(item.providerId, {
    title: "تم رفض عرض السعر",
    body: `رفض العميل عرض السعر للطلب رقم ${id}.`,
    type: "price_rejected",
    meta: { requestId: id, price: item.price },
  });

  res.json({ item });
};



