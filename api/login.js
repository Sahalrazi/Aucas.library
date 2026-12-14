const { readBody, safeEqual, sign, sendJson, requireMethod } = require("./_auth");

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, "POST")) return;
  const accessCode = process.env.LIBRARY_ACCESS_CODE;
  const sessionSecret = process.env.LIBRARY_SESSION_SECRET;
  if (!accessCode || accessCode.length < 24 || !sessionSecret || sessionSecret.length < 32) {
    return sendJson(res, 503, {
      error: "Login is not configured. Set LIBRARY_ACCESS_CODE (24+ characters) and LIBRARY_SESSION_SECRET (32+ characters) in Vercel, then redeploy."
    });
  }

  let body;
  try {
    body = readBody(req);
  } catch {
    return sendJson(res, 400, { error: "Invalid request body." });
  }
  if (typeof body.accessCode !== "string" || body.accessCode.length > 256 ||
      !safeEqual(body.accessCode, accessCode)) {
    return sendJson(res, 401, { error: "That access code is not correct. Please try again." });
  }

  try {
    const token = sign({ sub: "library-owner", exp: Date.now() + 8 * 60 * 60 * 1000 });
    return sendJson(res, 200, { token, expiresIn: 8 * 60 * 60 });
  } catch {
    return sendJson(res, 503, { error: "Login could not start. Check the Vercel session configuration." });
  }
};
