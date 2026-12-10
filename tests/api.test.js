const test = require("node:test");
const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");

function responseStub() {
  return {
    headers: {},
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    setHeader(name, value) { this.headers[name] = value; },
    end(value) { this.body = JSON.parse(value); }
  };
}

function makeToken(exp = Date.now() + 60_000) {
  const encoded = Buffer.from(JSON.stringify({
    sub: process.env.LIBRARY_USERNAME,
    exp
  })).toString("base64url");
  const signature = createHmac("sha256", process.env.LIBRARY_SESSION_SECRET).update(encoded).digest("base64url");
  return `${encoded}.${signature}`;
}

test("login rejects invalid credentials and returns a signed token for valid credentials", async () => {
  process.env.LIBRARY_USERNAME = "test-admin";
  process.env.LIBRARY_PASSWORD = "test-password";
  process.env.LIBRARY_SESSION_SECRET = "test-secret-that-is-long-enough";
  const handler = require("../api/login");

  const denied = responseStub();
  await handler({ method: "POST", body: { username: "test-admin", password: "wrong" } }, denied);
  assert.equal(denied.statusCode, 401);

  const accepted = responseStub();
  await handler({ method: "POST", body: { username: "test-admin", password: "test-password" } }, accepted);
  assert.equal(accepted.statusCode, 200);
  assert.ok(accepted.body.token);
});

test("library API requires a valid session and persists the shared state through Supabase", async () => {
  process.env.LIBRARY_USERNAME = "test-admin";
  process.env.LIBRARY_SESSION_SECRET = "test-secret-that-is-long-enough";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-only-key";
  const handler = require("../api/library");

  const denied = responseStub();
  await handler({ method: "GET", headers: {} }, denied);
  assert.equal(denied.statusCode, 401);

  const expired = responseStub();
  await handler({
    method: "GET",
    headers: { authorization: `Bearer ${makeToken(Date.now() - 1)}` }
  }, expired);
  assert.equal(expired.statusCode, 401);

  const calls = [];
  const previousFetch = global.fetch;
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => [] };
  };

  try {
    const saved = responseStub();
    const data = { members: [], records: [], departments: ["BCA"], deleted: [] };
    await handler({
      method: "PUT",
      headers: { authorization: `Bearer ${makeToken()}` },
      body: { data }
    }, saved);
    assert.equal(saved.statusCode, 200);
    assert.equal(saved.body.saved, true);
    assert.equal(calls[0].options.method, "POST");
    assert.match(calls[0].url, /library_state\?on_conflict=id$/);
    assert.equal(calls[0].options.headers.apikey, "server-only-key");

    const invalid = responseStub();
    await handler({
      method: "PUT",
      headers: { authorization: `Bearer ${makeToken()}` },
      body: { data: { members: [] } }
    }, invalid);
    assert.equal(invalid.statusCode, 400);
    assert.equal(calls.length, 1);
  } finally {
    global.fetch = previousFetch;
  }
});

test("photo API stores valid images and rejects unauthenticated uploads", async () => {
  process.env.LIBRARY_USERNAME = "test-admin";
  process.env.LIBRARY_SESSION_SECRET = "test-secret-that-is-long-enough";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-only-key";
  const handler = require("../api/photo");
  const denied = responseStub();
  await handler({ method: "POST", headers: {}, body: { photo: "data:image/png;base64,iVBORw0KGgo=" } }, denied);
  assert.equal(denied.statusCode, 401);

  const previousFetch = global.fetch;
  global.fetch = async () => ({ ok: true });
  try {
    const accepted = responseStub();
    await handler({
      method: "POST",
      headers: { authorization: `Bearer ${makeToken()}` },
      body: { photo: "data:image/png;base64,iVBORw0KGgo=" }
    }, accepted);
    assert.equal(accepted.statusCode, 200);
    assert.match(accepted.body.url, /library-photos\/.+\.png$/);
  } finally {
    global.fetch = previousFetch;
  }
});
