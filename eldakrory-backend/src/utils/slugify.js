/**
 * Simple slugify (supports Arabic letters too)
 * - lowercase
 * - spaces -> "-"
 * - removes weird symbols (keeps letters/numbers/arabic and "-")
 */
function slugify(input) {
  return String(input || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^\w\u0600-\u06FF-]+/g, "")
    .replace(/-+/g, "-");
}

module.exports = { slugify };
