const { randomUUID } = require("node:crypto");
const { readBody, verify, sendJson, requireMethod } = require("./_auth");

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, "POST")) return;
  if (!verify(req)) return sendJson(res, 401, { error: "Session expired. Please sign in again." });

  const url = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return sendJson(res, 503, { error: "Photo storage is not configured." });

  let body;
  try {
    body = readBody(req);
  } catch {
    return sendJson(res, 400, { error: "Invalid request body" });
  }
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(body.photo || "");
  if (!match) return sendJson(res, 400, { error: "Upload a JPEG, PNG, or WebP photo." });

  const image = Buffer.from(match[2], "base64");
  if (!image.length || image.length > 2 * 1024 * 1024) return sendJson(res, 413, { error: "Photo must be under 2 MB." });

  const extension = match[1] === "image/jpeg" ? "jpg" : match[1].slice(6);
  const path = `${randomUUID()}.${extension}`;
  try {
    const response = await fetch(`${url}/storage/v1/object/library-photos/${path}`, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": match[1],
        "x-upsert": "false"
      },
      body: image
    });
    if (!response.ok) return sendJson(res, 502, { error: "Photo upload failed. Check that the library-photos bucket exists." });
    return sendJson(res, 200, { url: `${url}/storage/v1/object/public/library-photos/${path}` });
  } catch {
    return sendJson(res, 502, { error: "Could not reach photo storage." });
  }
};
