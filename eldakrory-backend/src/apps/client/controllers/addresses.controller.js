const { Client, ClientAddress } = require("../../../models");

function serializeAddress(a) {
  return {
    id: a.id,
    label: a.label,
    fullAddress: a.fullAddress,
    city: a.city,
    phone: a.phone,
    isDefault: a.isDefault,
  };
}

async function setDefaultAddress(clientId, addressId) {
  await ClientAddress.update({ isDefault: false }, { where: { clientId } });
  await ClientAddress.update({ isDefault: true }, { where: { clientId, id: addressId } });
}

exports.list = async (req, res) => {
  const clientId = req.auth.sub;
  const items = await ClientAddress.findAll({
    where: { clientId },
    order: [
      ["isDefault", "DESC"],
      ["id", "DESC"],
    ],
  });

  res.json({ items: items.map(serializeAddress) });
};

exports.create = async (req, res) => {
  const clientId = req.auth.sub;
  const { label, fullAddress, city, phone, isDefault } = req.body || {};

  if (!label || !fullAddress) {
    return res.status(400).json({ message: "label and fullAddress are required" });
  }

  let resolvedPhone = phone ? String(phone).trim() : "";
  if (!resolvedPhone) {
    const client = await Client.findByPk(clientId, { attributes: ["phone"] });
    resolvedPhone = client?.phone || "";
  }

  const item = await ClientAddress.create({
    clientId,
    label: String(label).trim(),
    fullAddress: String(fullAddress).trim(),
    city: city ? String(city).trim() : null,
    phone: resolvedPhone || null,
    isDefault: Boolean(isDefault),
  });

  if (item.isDefault) {
    await setDefaultAddress(clientId, item.id);
  } else {
    // If this is the first address, make it default.
    const total = await ClientAddress.count({ where: { clientId } });
    if (total === 1) await setDefaultAddress(clientId, item.id);
  }

  const saved = await ClientAddress.findByPk(item.id);
  res.status(201).json({ item: serializeAddress(saved) });
};

exports.update = async (req, res) => {
  const clientId = req.auth.sub;
  const id = Number(req.params.id);

  const item = await ClientAddress.findOne({ where: { id, clientId } });
  if (!item) return res.status(404).json({ message: "Address not found" });

  const { label, fullAddress, city, phone, isDefault } = req.body || {};

  if (label !== undefined) item.label = String(label || "").trim();
  if (fullAddress !== undefined) item.fullAddress = String(fullAddress || "").trim();
  if (city !== undefined) item.city = city ? String(city).trim() : null;
  if (phone !== undefined) item.phone = phone ? String(phone).trim() : null;

  await item.save();

  if (isDefault === true) {
    await setDefaultAddress(clientId, item.id);
  }

  const saved = await ClientAddress.findByPk(item.id);
  res.json({ item: serializeAddress(saved) });
};

exports.remove = async (req, res) => {
  const clientId = req.auth.sub;
  const id = Number(req.params.id);

  const item = await ClientAddress.findOne({ where: { id, clientId } });
  if (!item) return res.status(404).json({ message: "Address not found" });

  const wasDefault = item.isDefault;
  await item.destroy();

  if (wasDefault) {
    const next = await ClientAddress.findOne({
      where: { clientId },
      order: [["id", "DESC"]],
    });
    if (next) await setDefaultAddress(clientId, next.id);
  }

  res.json({ ok: true });
};

exports.setDefault = async (req, res) => {
  const clientId = req.auth.sub;
  const id = Number(req.params.id);

  const item = await ClientAddress.findOne({ where: { id, clientId } });
  if (!item) return res.status(404).json({ message: "Address not found" });

  await setDefaultAddress(clientId, item.id);
  const saved = await ClientAddress.findByPk(item.id);
  res.json({ item: serializeAddress(saved) });
};
