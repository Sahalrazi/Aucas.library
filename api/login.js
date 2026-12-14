const database = require("./_database");
const accounts = require("./_accounts");
const { readBody, safeEqual, sign, sendJson, requireMethod } = require("./_auth");
const { verifyPassword } = require("./_password");

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, "POST")) return;
  let body;
  try {
    body = readBody(req);
  } catch {
    return sendJson(res, 400, { error: "Invalid request body" });
  }

  if (typeof body.username !== "string" || typeof body.password !== "string" || body.password.length > 128) {
    return sendJson(res, 400, { error: "Enter a valid username and password." });
  }
  if (!process.env.LIBRARY_SESSION_SECRET || process.env.LIBRARY_SESSION_SECRET.length < 32) {
    return sendJson(res, 503, { error: "LIBRARY_SESSION_SECRET must be set to a random value of at least 32 characters." });
  }

  let admin = null;
  if (process.env.DATABASE_URL) {
    try {
      const sql = database.getSql(process.env.DATABASE_URL);
      admin = await accounts.getAdmin(sql);
    } catch {
      return sendJson(res, 503, { error: "Account storage is unavailable. Check the Neon DATABASE_URL and database connection." });
    }
  }

  if (admin) {
    const matchesPassword = await verifyPassword(body.password, admin.password_salt, admin.password_hash);
    if (body.username.trim().toLowerCase() !== admin.username || !matchesPassword) {
      return sendJson(res, 401, { error: "Invalid username or password." });
    }
    const token = sign({ sub: "library-owner", exp: Date.now() + 8 * 60 * 60 * 1000 });
    return sendJson(res, 200, { token, username: admin.username, expiresIn: 8 * 60 * 60 });
  }

  const legacyConfigured = process.env.LIBRARY_USERNAME && process.env.LIBRARY_PASSWORD;
  if (!legacyConfigured) {
    return sendJson(res, 409, { error: "No administrator account exists yet. Use first-time registration to set one up." });
  }
  if (!safeEqual(body.username, process.env.LIBRARY_USERNAME) ||
      !safeEqual(body.password, process.env.LIBRARY_PASSWORD)) {
    return sendJson(res, 401, { error: "Invalid username or password" });
  }

  try {
    const token = sign({ sub: process.env.LIBRARY_USERNAME, exp: Date.now() + 8 * 60 * 60 * 1000 });
    return sendJson(res, 200, { token, expiresIn: 8 * 60 * 60 });
  } catch {
    return sendJson(res, 503, { error: "Login is not configured correctly" });
  }
};
