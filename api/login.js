const { readBody, safeEqual, sign, sendJson, requireMethod } = require("./_auth");

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, "POST")) return;
  const required = ["LIBRARY_USERNAME", "LIBRARY_PASSWORD", "LIBRARY_SESSION_SECRET"];
  if (required.some(name => !process.env[name])) {
    return sendJson(res, 503, { error: "Login is not configured. Set the required Vercel environment variables." });
  }

  let body;
  try {
    body = readBody(req);
  } catch {
    return sendJson(res, 400, { error: "Invalid request body" });
  }

  if (!safeEqual(body.username || "", process.env.LIBRARY_USERNAME) ||
      !safeEqual(body.password || "", process.env.LIBRARY_PASSWORD)) {
    return sendJson(res, 401, { error: "Invalid username or password" });
  }

  try {
    const token = sign({ sub: process.env.LIBRARY_USERNAME, exp: Date.now() + 8 * 60 * 60 * 1000 });
    return sendJson(res, 200, { token, expiresIn: 8 * 60 * 60 });
  } catch {
    return sendJson(res, 503, { error: "Login is not configured correctly" });
  }
};
