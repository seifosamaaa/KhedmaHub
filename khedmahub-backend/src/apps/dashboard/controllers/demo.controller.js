// src/apps/dashboard/controllers/demo.controller.js
// Public demo endpoints + authenticated demo session lifecycle.
//
//  GET  /demo/info    (public)  -> demo credentials for the login page,
//                                  or { enabled: false } when unset. The
//                                  credentials are intentionally public;
//                                  no real secrets ever flow through here.
//  GET  /demo/status  (public)  -> is the demo slot free right now?
//  POST /demo/logout  (authed)  -> ends ONLY the caller's own demo session
//                                  and triggers the baseline restoration.

const demoSession = require("../../../services/demoSession");
const { asyncHandler } = require("../../../utils/asyncHandler");

function demoConfig() {
  const email = process.env.DEMO_ADMIN_EMAIL || "";
  const password = process.env.DEMO_ADMIN_PASSWORD || "";
  return { email, password, enabled: Boolean(email && password) };
}

/**
 * GET /demo/info
 * Public by design: these are the shared demo credentials shown on the login
 * page. Disabled (empty) when the deployment has no demo account configured.
 */
exports.info = asyncHandler(async (req, res) => {
  const { email, password, enabled } = demoConfig();
  if (!enabled) return res.json({ enabled: false });
  res.json({ enabled: true, email, password });
});

/** GET /demo/status — public availability probe used by the login page. */
exports.status = asyncHandler(async (req, res) => {
  const availability = await demoSession.getDemoAvailability();
  res.json({ ...availability, inactivityMinutes: demoSession.INACTIVITY_MS / 60000 });
});

/**
 * POST /demo/logout
 * Requires a valid dashboard token; ends only the session named by the
 * token's `sid`, and only when that session belongs to the token's subject.
 */
exports.logout = asyncHandler(async (req, res) => {
  const sid = req.auth && req.auth.sid;
  const sub = req.auth && req.auth.sub;
  if (!sid) {
    return res.json({ ended: false, message: "Not a demo session." });
  }

  const owned = await demoSession.isSessionOwnedBy(sid, sub);
  if (!owned) {
    // Invalid/foreign sid: identical response, no information leak.
    return res.json({ ended: false, message: "Not a demo session." });
  }

  try {
    const r = await demoSession.endSession(sid, "logout");
    return res.json({
      ended: r.ended,
      restored: r.restored,
      message: "Demo session ended and data restored.",
    });
  } catch (err) {
    // Restoration failed: report honestly — the slot stays held so the
    // dataset cannot be handed to the next visitor in a mutated state.
    return res.status(500).json({
      ended: true,
      restored: false,
      message:
        "Demo session ended, but data restoration failed. The demo is temporarily locked while the operator restores the dataset.",
    });
  }
});
