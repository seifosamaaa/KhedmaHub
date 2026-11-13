const jwt = require("jsonwebtoken");

/**
 * JWT helpers:
 * - We keep separate secrets for client/provider/dashboard (clear separation)
 */
function signToken(payload, secret, expiresIn) {
  return jwt.sign(payload, secret, { expiresIn });
}

function verifyToken(token, secret) {
  // Pin the algorithm: only tokens signed with HS256 by our secrets are valid.
  return jwt.verify(token, secret, { algorithms: ["HS256"] });
}

module.exports = { signToken, verifyToken };
