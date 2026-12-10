const test = require("node:test");
const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");

function responseStub() {
  return {
    headers: {},
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    setHeader(name, value) { this.headers[name] = value; },
    end(value) {
      this.rawBody = value;
      if (Buffer.isBuffer(value)) {
        this.body = value;
      } else {
        this.body = JSON.parse(value);
      }
    }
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

test("library API requires a valid session and stores shared state in Neon", async () => {
  process.env.LIBRARY_USERNAME = "test-admin";
  process.env.LIBRARY_SESSION_SECRET = "test-secret-that-is-long-enough";
  process.env.DATABASE_URL = "postgresql://test-connection";
  const database = require("../api/_database");
  const originalGetSql = database.getSql;
  const calls = [];
  const data = { members: [], records: [], departments: ["BCA"], deleted: [] };
  database.getSql = connectionString => {
    assert.equal(connectionString, process.env.DATABASE_URL);
    return async (strings, ...values) => {
      const query = strings.join("?");
      calls.push({ query, values });
      return query.includes("SELECT") ? [{ payload: data }] : [];
    };
  };
  const handler = require("../api/library");

  try {
    const denied = responseStub();
    await handler({ method: "GET", headers: {} }, denied);
    assert.equal(denied.statusCode, 401);

    const expired = responseStub();
    await handler({
      method: "GET",
      headers: { authorization: `Bearer ${makeToken(Date.now() - 1)}` }
    }, expired);
    assert.equal(expired.statusCode, 401);

    const loaded = responseStub();
    await handler({
      method: "GET",
      headers: { authorization: `Bearer ${makeToken()}` }
    }, loaded);
    assert.equal(loaded.statusCode, 200);
    assert.deepEqual(loaded.body.data, data);
    assert.match(calls[0].query, /SELECT payload FROM library_state/);

    const saved = responseStub();
    await handler({
      method: "PUT",
      headers: { authorization: `Bearer ${makeToken()}` },
      body: { data }
    }, saved);
    assert.equal(saved.statusCode, 200);
    assert.equal(saved.body.saved, true);
    assert.match(calls[1].query, /INSERT INTO library_state/);
    assert.equal(calls[1].values[0], JSON.stringify(data));

    const invalid = responseStub();
    await handler({
      method: "PUT",
      headers: { authorization: `Bearer ${makeToken()}` },
      body: { data: { members: [] } }
    }, invalid);
    assert.equal(invalid.statusCode, 400);
    assert.equal(calls.length, 2);

    delete process.env.DATABASE_URL;
    const unconfigured = responseStub();
    await handler({
      method: "GET",
      headers: { authorization: `Bearer ${makeToken()}` }
    }, unconfigured);
    assert.equal(unconfigured.statusCode, 503);
  } finally {
    process.env.DATABASE_URL = "postgresql://test-connection";
    database.getSql = originalGetSql;
  }
});

test("photo API stores valid images in Vercel Blob and rejects unauthenticated uploads", async () => {
  process.env.LIBRARY_USERNAME = "test-admin";
  process.env.LIBRARY_SESSION_SECRET = "test-secret-that-is-long-enough";
  process.env.BLOB_READ_WRITE_TOKEN = "test-token";
  const blobSdk = require("@vercel/blob");
  const originalPut = blobSdk.put;
  const originalGet = blobSdk.get;
  const uploads = [];
  const reads = [];
  blobSdk.put = async (...args) => {
    uploads.push(args);
    return { pathname: "library-photos/library-photo.png" };
  };
  blobSdk.get = async (...args) => {
    reads.push(args);
    return {
      statusCode: 200,
      blob: { contentType: "image/png" },
      stream: new Response(Buffer.from("photo-bytes")).body
    };
  };
  const handler = require("../api/photo");

  try {
    const denied = responseStub();
    await handler({ method: "POST", headers: {}, body: { photo: "data:image/png;base64,iVBORw0KGgo=" } }, denied);
    assert.equal(denied.statusCode, 401);

    const deniedRead = responseStub();
    await handler({ method: "GET", headers: {}, query: { pathname: "library-photos/library-photo.png" } }, deniedRead);
    assert.equal(deniedRead.statusCode, 401);

    const read = responseStub();
    await handler({
      method: "GET",
      headers: { authorization: `Bearer ${makeToken()}` },
      query: { pathname: "library-photos/library-photo.png" }
    }, read);
    assert.equal(read.statusCode, 200);
    assert.equal(read.headers["Content-Type"], "image/png");
    assert.equal(read.headers["Cache-Control"], "private, no-store");
    assert.equal(read.body.toString(), "photo-bytes");
    assert.deepEqual(reads[0], ["library-photos/library-photo.png", { access: "private" }]);

    const invalidPath = responseStub();
    await handler({
      method: "GET",
      headers: { authorization: `Bearer ${makeToken()}` },
      query: { pathname: "library-photos/../private.png" }
    }, invalidPath);
    assert.equal(invalidPath.statusCode, 400);
    assert.equal(reads.length, 1);

    const accepted = responseStub();
    await handler({
      method: "POST",
      headers: { authorization: `Bearer ${makeToken()}` },
      body: { photo: "data:image/png;base64,iVBORw0KGgo=" }
    }, accepted);
    assert.equal(accepted.statusCode, 200);
    assert.equal(accepted.body.pathname, "library-photos/library-photo.png");
    assert.match(uploads[0][0], /^library-photos\/.+\.png$/);
    assert.equal(uploads[0][2].access, "private");
  } finally {
    blobSdk.put = originalPut;
    blobSdk.get = originalGet;
  }
});
