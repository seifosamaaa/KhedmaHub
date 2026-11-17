const { verifyToken } = require("../utils/jwt");
const { getAuthState } = require("../utils/tokenVersion");
const demoSession = require("../services/demoSession");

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

    // Demo tokens carry `sid`: the request is only valid while its demo
    // session is active. Every authenticated demo request doubles as an
    // activity heartbeat (30-min inactivity window).
    if (payload.sid) {
      const active = await demoSession.isSessionActive(payload.sid);
      if (!active) {
        return res.status(401).json({
          code: "demo_session_ended",
          message: "Demo session ended. The dataset has been restored.",
        });
      }
      await demoSession.touchSession(payload.sid);
    }

    req.auth = payload;
    next();
  } catch {
    return res.status(401).json({ message: "Invalid token" });
  }
}

module.exports = { requireDashboardAuth };
