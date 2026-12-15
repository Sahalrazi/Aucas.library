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
    sub: "library-owner",
    exp
  })).toString("base64url");
  const signature = createHmac("sha256", process.env.LIBRARY_SESSION_SECRET).update(encoded).digest("base64url");
  return `${encoded}.${signature}`;
}

test("single access code login issues a signed session and rejects invalid codes", async () => {
  const handler = require("../api/login");
  const originalAccessCode = process.env.LIBRARY_ACCESS_CODE;
  const originalSessionSecret = process.env.LIBRARY_SESSION_SECRET;
  process.env.LIBRARY_ACCESS_CODE = "a-private-random-access-code-123";
  process.env.LIBRARY_SESSION_SECRET = "test-secret-that-is-long-enough-123";
  try {
    process.env.LIBRARY_ACCESS_CODE = "short";
    const weakConfiguration = responseStub();
    await handler({ method: "POST", body: { accessCode: "short" } }, weakConfiguration);
    assert.equal(weakConfiguration.statusCode, 503);
    process.env.LIBRARY_ACCESS_CODE = "a-private-random-access-code-123";

    const denied = responseStub();
    await handler({ method: "POST", body: { accessCode: "wrong-code" } }, denied);
    assert.equal(denied.statusCode, 401);

    const invalidInput = responseStub();
    await handler({ method: "POST", body: { username: "admin", password: "password" } }, invalidInput);
    assert.equal(invalidInput.statusCode, 401);

    const accepted = responseStub();
    await handler({ method: "POST", body: { accessCode: process.env.LIBRARY_ACCESS_CODE } }, accepted);
    assert.equal(accepted.statusCode, 200);
    assert.ok(accepted.body.token);
    const { verify } = require("../api/_auth");
    assert.equal(verify({ headers: { authorization: `Bearer ${accepted.body.token}` } }), true);
  } finally {
    if (originalAccessCode === undefined) delete process.env.LIBRARY_ACCESS_CODE;
    else process.env.LIBRARY_ACCESS_CODE = originalAccessCode;
    if (originalSessionSecret === undefined) delete process.env.LIBRARY_SESSION_SECRET;
    else process.env.LIBRARY_SESSION_SECRET = originalSessionSecret;
  }
});

test("library API requires a valid session and stores shared state in Neon", async () => {
  process.env.LIBRARY_SESSION_SECRET = "test-secret-that-is-long-enough-123";
  process.env.DATABASE_URL = "postgresql://test-connection";
  process.env.DEMO_PUBLIC_MODE = "false";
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
  process.env.LIBRARY_SESSION_SECRET = "test-secret-that-is-long-enough-123";
  process.env.BLOB_READ_WRITE_TOKEN = "test-token";
  process.env.DEMO_PUBLIC_MODE = "false";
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
    delete process.env.DEMO_PUBLIC_MODE;
    blobSdk.put = originalPut;
    blobSdk.get = originalGet;
  }
});

test("demo photo API permits public upload and read", async () => {
  process.env.DEMO_PUBLIC_MODE = "true";
  process.env.BLOB_READ_WRITE_TOKEN = "test-token";
  const blobSdk = require("@vercel/blob");
  const originalPut = blobSdk.put;
  const originalGet = blobSdk.get;
  delete require.cache[require.resolve("../api/photo")];
  blobSdk.put = async (...args) => ({ pathname: "library-photos/demo-photo.png", args });
  blobSdk.get = async () => ({
    statusCode: 200,
    blob: { contentType: "image/png" },
    stream: new Response(Buffer.from("demo-photo")).body
  });
  const handler = require("../api/photo");
  try {
    const uploaded = responseStub();
    await handler({ method: "POST", headers: {}, body: { photo: "data:image/png;base64,iVBORw0KGgo=" } }, uploaded);
    assert.equal(uploaded.statusCode, 200);
    assert.equal(uploaded.body.pathname, "library-photos/demo-photo.png");

    const read = responseStub();
    await handler({ method: "GET", headers: {}, query: { pathname: "library-photos/demo-photo.png" } }, read);
    assert.equal(read.statusCode, 200);
    assert.equal(read.body.toString(), "demo-photo");
  } finally {
    delete process.env.DEMO_PUBLIC_MODE;
    blobSdk.put = originalPut;
    blobSdk.get = originalGet;
  }
});
