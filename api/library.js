const { readBody, verify, sendJson } = require("./_auth");

const emptyData = () => ({ members: [], records: [], departments: ["BCA", "BBA", "BCOM", "BSC", "BA English", "Other"], deleted: [] });

function validData(data) {
  return data && Array.isArray(data.members) && Array.isArray(data.records) &&
    Array.isArray(data.departments) && Array.isArray(data.deleted);
}

function databaseConfig() {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return { url, key };
}

module.exports = async function handler(req, res) {
  if (!["GET", "PUT"].includes(req.method)) {
    res.setHeader("Allow", "GET, PUT");
    return sendJson(res, 405, { error: "Method not allowed" });
  }
  if (!verify(req)) return sendJson(res, 401, { error: "Session expired. Please sign in again." });

  const config = databaseConfig();
  if (!config) return sendJson(res, 503, { error: "Database is not configured. Add the Supabase environment variables in Vercel." });

  const headers = {
    apikey: config.key,
    Authorization: `Bearer ${config.key}`,
    "Content-Type": "application/json"
  };
  const endpoint = `${config.url}/rest/v1/library_state?id=eq.1`;

  try {
    if (req.method === "GET") {
      const response = await fetch(`${endpoint}&select=payload`, { headers, cache: "no-store" });
      if (!response.ok) return sendJson(res, 502, { error: "Could not read the library database. Check the Supabase schema setup." });
      const rows = await response.json();
      return sendJson(res, 200, { data: rows[0]?.payload || null });
    }

    let body;
    try {
      body = readBody(req);
    } catch {
      return sendJson(res, 400, { error: "Invalid request body" });
    }
    if (!validData(body.data)) return sendJson(res, 400, { error: "Library data is incomplete" });

    const response = await fetch(`${config.url}/rest/v1/library_state?on_conflict=id`, {
      method: "POST",
      headers: { ...headers, Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ id: 1, payload: body.data, updated_at: new Date().toISOString() })
    });
    if (!response.ok) return sendJson(res, 502, { error: "Could not save library data. Check database access and payload size." });
    return sendJson(res, 200, { saved: true });
  } catch {
    return sendJson(res, 502, { error: "Database request failed. Check Supabase connectivity." });
  }
};
