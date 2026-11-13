function requireDashboardRole(roles = []) {
  return (req, res, next) => {
    const role = req.auth?.role;
    if (!role) return res.status(403).json({ message: "Missing role" });

    if (!roles.includes(role)) {
      return res.status(403).json({ message: "Insufficient role" });
    }
    next();
  };
}

module.exports = { requireDashboardRole };
