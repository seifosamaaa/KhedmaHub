/**
 * Wrap async controllers to auto-forward errors to errorHandler
 */
module.exports.asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);
