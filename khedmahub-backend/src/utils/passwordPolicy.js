/**
 * Password policy — backend is the single source of truth.
 *
 * Rules:
 *  - 8..72 characters (72 bytes is bcrypt's input limit; bcryptjs silently
 *    truncates beyond that, so we reject rather than store a truncated secret).
 *  - at least one uppercase letter (A-Z)
 *  - at least one lowercase letter (a-z)
 *  - at least one digit (0-9)
 *  - at least one special character
 *  - no whitespace anywhere
 *  - not a common/known-weak password (small maintainable blocklist)
 */

const MIN_LENGTH = 8;
const MAX_LENGTH = 72; // bcrypt operates on 72 bytes; document: max password length = 72

const COMMON_PASSWORDS = new Set([
  "password", "password1", "password123", "passw0rd", "p@ssword",
  "12345678", "123456789", "1234567890", "qwerty123", "qwertyui",
  "abc12345", "abcd1234", "iloveyou1", "admin123", "admin1234",
  "letmein12", "welcome1", "welcome12", "monkey123", "dragon123",
  "football1", "baseball1", "sunshine1", "princess1", "master123",
  "Kh@nhub123", "Admin12345", "User12345", "P@ssw0rd123", "Passw0rd!",
  "P@ssword1", "Aa123456!", "Qwerty123!", "1q2w3e4r5t", "1qaz2wsx3e",
]);

// Nothing fancy: enough to catch the obvious ones without a heavy library.
function isCommonPassword(pw) {
  const flat = pw.toLowerCase().replace(/[0-9@#$%^&*!_.-]/g, (c) =>
    /[0-9]/.test(c) ? "" : { "@": "a", $: "s", "#": "h", "!": "i" }[c] || c
  );
  return COMMON_PASSWORDS.has(pw.toLowerCase()) || COMMON_PASSWORDS.has(flat);
}

/**
 * @returns {{ ok: boolean, errors: string[] }} machine-readable errors
 */
function validatePassword(plain) {
  const pw = String(plain ?? "");
  const errors = [];

  if (pw.length < MIN_LENGTH) errors.push("minLength");
  if (pw.length > MAX_LENGTH) errors.push("maxLength");
  if (!/[A-Z]/.test(pw)) errors.push("uppercase");
  if (!/[a-z]/.test(pw)) errors.push("lowercase");
  if (!/[0-9]/.test(pw)) errors.push("digit");
  if (!/[^A-Za-z0-9]/.test(pw)) errors.push("special");
  if (/\s/.test(pw)) errors.push("whitespace");
  if (pw.length >= MIN_LENGTH && pw.length <= MAX_LENGTH && isCommonPassword(pw)) {
    errors.push("commonPassword");
  }

  return { ok: errors.length === 0, errors };
}

/** Human message for API responses (single string keeps contracts simple). */
function passwordPolicyMessage(errors) {
  const map = {
    minLength: "at least 8 characters",
    maxLength: "at most 72 characters",
    uppercase: "an uppercase letter",
    lowercase: "a lowercase letter",
    digit: "a number",
    special: "a special character",
    whitespace: "no whitespace",
    commonPassword: "not be a common/weak password",
  };
  const list = (errors || []).map((e) => map[e] || e).join(", ");
  return `Password must contain: ${list}.`;
}

module.exports = { validatePassword, passwordPolicyMessage, MIN_LENGTH, MAX_LENGTH };
