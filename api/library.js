const database = require("./_database");
const { readBody, verify, sendJson } = require("./_auth");

function validData(data) {
  return data && Array.isArray(data.members) && Array.isArray(data.records) &&
    Array.isArray(data.departments) && Array.isArray(data.deleted) &&
    (!data.books || Array.isArray(data.books)) &&
    (!data.deletedDepartments || Array.isArray(data.deletedDepartments));
}

module.exports = async function handler(req, res) {
  if (!["GET", "PUT"].includes(req.method)) {
    res.setHeader("Allow", "GET, PUT");
    return sendJson(res, 405, { error: "Method not allowed" });
  }
  const publicDemoMode = process.env.DEMO_PUBLIC_MODE !== "false";
  if (!publicDemoMode && !verify(req)) return sendJson(res, 401, { error: "Session expired. Please sign in again." });

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return sendJson(res, 503, { error: "Cloud database is not configured in Vercel." });

  let sql;
  try {
    sql = database.getSql(connectionString);
  } catch {
    return sendJson(res, 503, { error: "Cloud database connection is not configured correctly." });
  }

  try {
    if (req.method === "GET") {
      const rows = await sql`SELECT payload FROM library_state WHERE id = 1`;
      return sendJson(res, 200, { data: rows[0]?.payload || null });
    }

    let body;
    try {
      body = readBody(req);
    } catch {
      return sendJson(res, 400, { error: "Invalid request body" });
    }
    if (!validData(body.data)) return sendJson(res, 400, { error: "Library data is incomplete" });

    await sql`
      INSERT INTO library_state (id, payload, updated_at)
      VALUES (1, ${JSON.stringify(body.data)}::jsonb, now())
      ON CONFLICT (id) DO UPDATE
      SET payload = EXCLUDED.payload, updated_at = EXCLUDED.updated_at
    `;
    return sendJson(res, 200, { saved: true });
  } catch {
    return sendJson(res, 502, { error: "Cloud database request failed. Check the Neon connection and schema." });
  }
};
