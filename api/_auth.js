const { createHmac, timingSafeEqual } = require("node:crypto");

function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body);
  return {};
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
}

function sign(payload) {
  const secret = process.env.LIBRARY_SESSION_SECRET;
  if (!secret) throw new Error("LIBRARY_SESSION_SECRET is not configured");
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${signature}`;
}

function verify(req) {
  const secret = process.env.LIBRARY_SESSION_SECRET;
  const header = req.headers?.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!secret || !token) return false;
  const [encoded, signature] = token.split(".");
  if (!encoded || !signature) return false;
  const expected = createHmac("sha256", secret).update(encoded).digest("base64url");
  if (!safeEqual(signature, expected)) return false;
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    return Number.isFinite(payload.exp) && payload.exp > Date.now() &&
      (payload.sub === "library-owner" ||
        (Boolean(process.env.LIBRARY_USERNAME) && payload.sub === process.env.LIBRARY_USERNAME));
  } catch {
    return false;
  }
}

function sendJson(res, status, value) {
  res.status(status).setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(value));
}

function requireMethod(req, res, method) {
  if (req.method === method) return true;
  res.setHeader("Allow", method);
  sendJson(res, 405, { error: "Method not allowed" });
  return false;
}

module.exports = { readBody, safeEqual, sign, verify, sendJson, requireMethod };
