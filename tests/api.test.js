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

test("legacy login remains available until an administrator account is registered", async () => {
  const handler = require("../api/login");
  delete process.env.DATABASE_URL;
  process.env.LIBRARY_USERNAME = "test-admin";
  process.env.LIBRARY_PASSWORD = "test-password";
  process.env.LIBRARY_SESSION_SECRET = "test-secret-that-is-long-enough-123";

  const denied = responseStub();
  await handler({ method: "POST", body: { username: "test-admin", password: "wrong" } }, denied);
  assert.equal(denied.statusCode, 401);

  const accepted = responseStub();
  await handler({ method: "POST", body: { username: "test-admin", password: "test-password" } }, accepted);
  assert.equal(accepted.statusCode, 200);
  assert.ok(accepted.body.token);
});

test("first admin registration, WhatsApp verification, login, and password recovery", async () => {
  const database = require("../api/_database");
  const originalGetSql = database.getSql;
  const originalFetch = global.fetch;
  const originalEnvironment = Object.fromEntries([
    "DATABASE_URL",
    "LIBRARY_SESSION_SECRET",
    "LIBRARY_OWNER_PHONE",
    "TWILIO_ACCOUNT_SID",
    "TWILIO_AUTH_TOKEN",
    "TWILIO_VERIFY_SERVICE_SID",
    "LIBRARY_USERNAME",
    "LIBRARY_PASSWORD"
  ].map(name => [name, process.env[name]]));
  process.env.DATABASE_URL = "postgresql://test-connection";
  process.env.LIBRARY_SESSION_SECRET = "test-secret-that-is-long-enough-123";
  process.env.LIBRARY_OWNER_PHONE = "+919876543210";
  process.env.TWILIO_ACCOUNT_SID = "AC-test";
  process.env.TWILIO_AUTH_TOKEN = "test-token";
  process.env.TWILIO_VERIFY_SERVICE_SID = "VA-test";
  delete process.env.LIBRARY_USERNAME;
  delete process.env.LIBRARY_PASSWORD;

  let admin = null;
  let canSendOtp = true;
  const queries = [];
  database.getSql = () => async (strings, ...values) => {
    const query = strings.join("?");
    queries.push({ query, values });
    if (query.includes("SELECT id, phone, username, password_salt, password_hash")) return admin ? [{ ...admin }] : [];
    if (query.includes("INSERT INTO public.library_admin")) {
      if (admin) return [];
      admin = {
        id: 1,
        phone: values[0],
        username: values[1],
        password_salt: values[2],
        password_hash: values[3]
      };
      return [{ id: 1, username: admin.username }];
    }
    if (query.includes("UPDATE public.library_admin")) {
      if (!admin || admin.phone !== values[2]) return [];
      admin.password_salt = values[0];
      admin.password_hash = values[1];
      return [{ id: 1 }];
    }
    if (query.includes("INSERT INTO public.library_auth_otp_limits")) {
      return canSendOtp ? [{ phone: values[0] }] : [];
    }
    return [];
  };
  global.fetch = async (url, options) => {
    const parameters = new URLSearchParams(options.body);
    if (String(url).endsWith("/Verifications")) {
      assert.equal(parameters.get("Channel"), "whatsapp");
      assert.equal(parameters.get("To"), "+919876543210");
      return { ok: true, status: 201, json: async () => ({ status: "pending" }) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ status: parameters.get("Code") === "123456" ? "approved" : "pending" })
    };
  };

  const authHandler = require("../api/auth");
  const loginHandler = require("../api/login");
  try {
    const status = responseStub();
    await authHandler({ method: "GET" }, status);
    assert.equal(status.statusCode, 200);
    assert.equal(status.body.registered, false);

    const deniedPhone = responseStub();
    await authHandler({ method: "POST", body: { action: "start-registration", phone: "+14155552671" } }, deniedPhone);
    assert.equal(deniedPhone.statusCode, 403);

    const sent = responseStub();
    await authHandler({ method: "POST", body: { action: "start-registration", phone: "+91 98765 43210" } }, sent);
    assert.equal(sent.statusCode, 200);
    assert.equal(sent.body.sent, true);

    canSendOtp = false;
    const rateLimited = responseStub();
    await authHandler({ method: "POST", body: { action: "start-registration", phone: "+919876543210" } }, rateLimited);
    assert.equal(rateLimited.statusCode, 429);
    canSendOtp = true;

    const invalidCode = responseStub();
    await authHandler({
      method: "POST",
      body: { action: "complete-registration", phone: "+919876543210", code: "000000", username: "library.admin", password: "a-strong-password-123" }
    }, invalidCode);
    assert.equal(invalidCode.statusCode, 400);
    assert.equal(admin, null);

    const registered = responseStub();
    await authHandler({
      method: "POST",
      body: { action: "complete-registration", phone: "+919876543210", code: "123456", username: "library.admin", password: "a-strong-password-123" }
    }, registered);
    assert.equal(registered.statusCode, 201);
    assert.equal(registered.body.username, "library.admin");
    assert.ok(registered.body.token);
    const { verify } = require("../api/_auth");
    assert.equal(verify({ headers: { authorization: `Bearer ${registered.body.token}` } }), true);

    const closedRegistration = responseStub();
    await authHandler({ method: "POST", body: { action: "start-registration", phone: "+919876543210" } }, closedRegistration);
    assert.equal(closedRegistration.statusCode, 409);

    const login = responseStub();
    await loginHandler({ method: "POST", body: { username: "library.admin", password: "a-strong-password-123" } }, login);
    assert.equal(login.statusCode, 200);
    assert.ok(login.body.token);

    const recoveryCode = responseStub();
    await authHandler({ method: "POST", body: { action: "start-recovery", phone: "+919876543210" } }, recoveryCode);
    assert.equal(recoveryCode.statusCode, 200);

    const recovered = responseStub();
    await authHandler({
      method: "POST",
      body: { action: "complete-recovery", phone: "+919876543210", code: "123456", password: "another-strong-password-456" }
    }, recovered);
    assert.equal(recovered.statusCode, 200);

    const newLogin = responseStub();
    await loginHandler({ method: "POST", body: { username: "library.admin", password: "another-strong-password-456" } }, newLogin);
    assert.equal(newLogin.statusCode, 200);
    assert.ok(queries.some(item => item.query.includes("CREATE TABLE IF NOT EXISTS public.library_admin")));
  } finally {
    database.getSql = originalGetSql;
    global.fetch = originalFetch;
    for (const [name, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test("library API requires a valid session and stores shared state in Neon", async () => {
  process.env.LIBRARY_USERNAME = "test-admin";
  process.env.LIBRARY_SESSION_SECRET = "test-secret-that-is-long-enough-123";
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
  process.env.LIBRARY_SESSION_SECRET = "test-secret-that-is-long-enough-123";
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
