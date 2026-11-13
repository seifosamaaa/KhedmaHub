const { verifyToken } = require("../utils/jwt");
const { isSessionValid } = require("../utils/tokenVersion");

async function requireDashboardAuth(req, res, next) {
  try {
    const auth = req.headers.authorization || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
    if (!token) return res.status(401).json({ message: "Missing token" });

    const payload = verifyToken(token, process.env.JWT_SECRET_DASHBOARD);
    if (payload.app !== "dashboard") {
      return res.status(403).json({ message: "Invalid token scope" });
    }

    // Session revocation: tokens issued before a password change are rejected
    // once admins.tokenVersion exists and no longer matches the `tv` claim.
    if (Number.isInteger(payload.sub)) {
      const valid = await isSessionValid(payload.sub, payload.tv);
      if (!valid) return res.status(401).json({ message: "Session expired. Please sign in again." });
    }

    req.auth = payload;
    next();
  } catch {
    return res.status(401).json({ message: "Invalid token" });
  }
}

module.exports = { requireDashboardAuth };
