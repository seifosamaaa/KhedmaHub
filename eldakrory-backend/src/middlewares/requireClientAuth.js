const { verifyToken } = require("../utils/jwt");

function requireClientAuth(req, res, next) {
  try {
    const auth = req.headers.authorization || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
    if (!token) return res.status(401).json({ message: "Missing token" });

    const payload = verifyToken(token, process.env.JWT_SECRET_CLIENT);
    if (payload.app !== "client") {
      return res.status(403).json({ message: "Invalid token scope" });
    }

    req.auth = payload; // { sub, app }
    next();
  } catch {
    return res.status(401).json({ message: "Invalid token" });
  }
}

module.exports = { requireClientAuth };
