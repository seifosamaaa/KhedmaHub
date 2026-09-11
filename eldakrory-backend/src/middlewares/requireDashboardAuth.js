const { verifyToken } = require("../utils/jwt");

function requireDashboardAuth(req, res, next) {
  try {
    const auth = req.headers.authorization || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
    if (!token) return res.status(401).json({ message: "Missing token" });

    const payload = verifyToken(token, process.env.JWT_SECRET_DASHBOARD);
    if (payload.app !== "dashboard") {
      return res.status(403).json({ message: "Invalid token scope" });
    }

    req.auth = payload;
    next();
  } catch {
    return res.status(401).json({ message: "Invalid token" });
  }
}

module.exports = { requireDashboardAuth };
