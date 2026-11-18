const { verifyToken } = require("../utils/jwt");
const { getAuthState } = require("../utils/tokenVersion");

async function requireDashboardAuth(req, res, next) {
  try {
    const auth = req.headers.authorization || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
    if (!token) return res.status(401).json({ message: "Missing token" });

    const payload = verifyToken(token, process.env.JWT_SECRET_DASHBOARD);
    if (payload.app !== "dashboard") {
      return res.status(403).json({ message: "Invalid token scope" });
    }

    if (Number.isInteger(payload.sub)) {
      // Single consolidated lookup: account existence + session-revocation
      // state in one query (post-migration) or one COUNT (pre-migration).
      // Generic responses: a deleted account is indistinguishable from any
      // other invalid token (no account-existence leak).
      const state = await getAuthState(payload.sub, payload.tv);
      if (!state.exists) return res.status(401).json({ message: "Invalid token" });
      if (!state.valid)
        return res.status(401).json({ message: "Session expired. Please sign in again." });
    }

    req.auth = payload;
    next();
  } catch {
    return res.status(401).json({ message: "Invalid token" });
  }
}

module.exports = { requireDashboardAuth };
