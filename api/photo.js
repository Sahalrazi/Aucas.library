const { randomUUID } = require("node:crypto");
const { get, put } = require("@vercel/blob");
const { readBody, verify, sendJson } = require("./_auth");

const photoPrefix = "library-photos/";

function getPhotoPathname(req) {
  const queryValue = req.query?.pathname;
  if (typeof queryValue === "string") return queryValue;
  return new URL(req.url || "/", "http://localhost").searchParams.get("pathname");
}

module.exports = async function handler(req, res) {
  if (!["GET", "POST"].includes(req.method)) {
    res.setHeader("Allow", "GET, POST");
    return sendJson(res, 405, { error: "Method not allowed" });
  }
  const publicDemoMode = process.env.DEMO_PUBLIC_MODE !== "false";
  if (!publicDemoMode && !verify(req)) return sendJson(res, 401, { error: "Session expired. Please sign in again." });
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return sendJson(res, 503, { error: "Photo storage is not configured. Connect a Vercel Blob store to this project." });
  }

  if (req.method === "GET") {
    const pathname = getPhotoPathname(req);
    if (!pathname || !pathname.startsWith(photoPrefix) || pathname.includes("..") || pathname.includes("\\")) {
      return sendJson(res, 400, { error: "Invalid photo path" });
    }

    try {
      const result = await get(pathname, { access: "private" });
      if (!result || result.statusCode !== 200) return sendJson(res, 404, { error: "Photo not found" });
      res.status(200);
      res.setHeader("Content-Type", result.blob.contentType);
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.end(Buffer.from(await new Response(result.stream).arrayBuffer()));
    } catch {
      return sendJson(res, 502, { error: "Photo could not be loaded from private storage." });
    }
  }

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
  try {
    const blob = await put(`library-photos/${randomUUID()}.${extension}`, image, {
      access: "private",
      contentType: match[1],
      addRandomSuffix: false
    });
    return sendJson(res, 200, { pathname: blob.pathname });
  } catch {
    return sendJson(res, 502, { error: "Photo upload failed. Check the Vercel Blob store connection." });
  }
};
