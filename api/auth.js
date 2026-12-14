const database = require("./_database");
const accounts = require("./_accounts");
const { readBody, sign, sendJson, requireMethod, safeEqual } = require("./_auth");
const { hashPassword } = require("./_password");
const { missingTwilioEnvironment, sendWhatsAppCode, checkWhatsAppCode } = require("./_twilio");

const ownerPhoneEnvironment = "LIBRARY_OWNER_PHONE";
const sessionSecretEnvironment = "LIBRARY_SESSION_SECRET";

function normalizePhone(value) {
  const phone = String(value || "").replace(/[\s()-]/g, "");
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : "";
}

function normalizeUsername(value) {
  const username = String(value || "").trim().toLowerCase();
  return /^[a-z0-9._-]{3,30}$/.test(username) ? username : "";
}

function validPassword(value) {
  return typeof value === "string" && value.length >= 12 && value.length <= 128;
}

function hasSessionSecret() {
  return Boolean(process.env[sessionSecretEnvironment] && process.env[sessionSecretEnvironment].length >= 32);
}

function configuredOwnerPhone() {
  return normalizePhone(process.env[ownerPhoneEnvironment]);
}

function missingRegistrationConfiguration() {
  const missing = [];
  if (!process.env.DATABASE_URL) missing.push("DATABASE_URL");
  if (!hasSessionSecret()) missing.push(sessionSecretEnvironment);
  if (!configuredOwnerPhone()) missing.push(ownerPhoneEnvironment);
  missing.push(...missingTwilioEnvironment());
  return [...new Set(missing)];
}

async function getSql() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not configured.");
  const sql = database.getSql(connectionString);
  await accounts.ensureAdminSchema(sql);
  return sql;
}

function matchesOwnerPhone(phone) {
  const ownerPhone = configuredOwnerPhone();
  return Boolean(ownerPhone && safeEqual(phone, ownerPhone));
}

function validVerificationCode(value) {
  return /^\d{4,10}$/.test(String(value || ""));
}

async function sendCode(phone) {
  try {
    await sendWhatsAppCode(phone);
    return null;
  } catch {
    return "Could not send a WhatsApp code. Check the Twilio Verify Service and WhatsApp channel.";
  }
}

async function verifyCode(phone, code) {
  return checkWhatsAppCode(phone, code);
}

module.exports = async function handler(req, res) {
  if (req.method === "GET") {
    let sql;
    try {
      sql = await getSql();
      const admin = await accounts.getAdmin(sql);
      return sendJson(res, 200, { registered: Boolean(admin) });
    } catch {
      return sendJson(res, 503, { error: "Account storage is unavailable. Check the Neon DATABASE_URL and database connection." });
    }
  }
  if (!requireMethod(req, res, "POST")) return;

  let body;
  try {
    body = readBody(req);
  } catch {
    return sendJson(res, 400, { error: "Invalid request body" });
  }

  let sql;
  try {
    sql = await getSql();
  } catch {
    return sendJson(res, 503, { error: "Account storage is unavailable. Check the Neon DATABASE_URL and database connection." });
  }

  if (body.action === "start-registration" || body.action === "complete-registration") {
    const missing = missingRegistrationConfiguration();
    if (missing.length) {
      return sendJson(res, 503, { error: `Registration setup is incomplete. Add these Vercel environment variables: ${missing.join(", ")}.` });
    }

    let admin;
    try {
      admin = await accounts.getAdmin(sql);
    } catch {
      return sendJson(res, 503, { error: "Could not check the existing administrator account." });
    }
    if (admin) return sendJson(res, 409, { error: "The library administrator is already registered." });

    const phone = normalizePhone(body.phone);
    if (!phone) return sendJson(res, 400, { error: "Enter a valid phone number in international format, including + and country code." });
    if (!matchesOwnerPhone(phone)) return sendJson(res, 403, { error: "This phone number is not allowed to register the library administrator." });

    if (body.action === "start-registration") {
      let canSend;
      try {
        canSend = await accounts.reserveOtpSend(sql, phone, "registration");
      } catch {
        return sendJson(res, 503, { error: "Could not apply WhatsApp verification limits. Check the Neon database schema." });
      }
      if (!canSend) return sendJson(res, 429, { error: "Please wait 30 seconds before requesting another code. A maximum of 5 codes can be sent per hour." });
      const error = await sendCode(phone);
      if (error) return sendJson(res, 502, { error });
      return sendJson(res, 200, { sent: true, message: "A verification code was sent to your WhatsApp number." });
    }

    const username = normalizeUsername(body.username);
    if (!username) return sendJson(res, 400, { error: "Username must be 3–30 characters using letters, numbers, dots, underscores or hyphens." });
    if (!validPassword(body.password)) return sendJson(res, 400, { error: "Choose a password with at least 12 characters." });
    const code = String(body.code || "");
    if (!validVerificationCode(code)) return sendJson(res, 400, { error: "Enter the WhatsApp verification code." });
    let registrationVerified;
    try {
      registrationVerified = await verifyCode(phone, code);
    } catch {
      return sendJson(res, 502, { error: "Could not verify the WhatsApp code. Check the Twilio Verify Service and try again." });
    }
    if (!registrationVerified) return sendJson(res, 400, { error: "The verification code is invalid or expired. Request a new code and try again." });

    const credentials = await hashPassword(body.password);
    try {
      const created = await accounts.createAdmin(sql, {
        phone,
        username,
        passwordSalt: credentials.salt,
        passwordHash: credentials.hash
      });
      if (!created.length) return sendJson(res, 409, { error: "The library administrator has already been registered." });
      const token = sign({ sub: "library-owner", exp: Date.now() + 8 * 60 * 60 * 1000 });
      return sendJson(res, 201, { token, username: created[0].username, expiresIn: 8 * 60 * 60 });
    } catch {
      return sendJson(res, 503, { error: "Could not create the administrator account. Check the Neon database schema and try again." });
    }
  }

  if (body.action === "start-recovery" || body.action === "complete-recovery") {
    const missing = missingRegistrationConfiguration();
    if (missing.length) {
      return sendJson(res, 503, { error: `WhatsApp password recovery is not configured. Add these Vercel environment variables: ${missing.join(", ")}.` });
    }

    const phone = normalizePhone(body.phone);
    if (!phone) return sendJson(res, 400, { error: "Enter the registered phone number in international format." });

    let admin;
    try {
      admin = await accounts.getAdmin(sql);
    } catch {
      return sendJson(res, 503, { error: "Could not check the administrator account." });
    }
    if (!admin) return sendJson(res, 409, { error: "No administrator account has been registered yet." });

    if (body.action === "start-recovery") {
      if (safeEqual(phone, admin.phone)) {
        let canSend;
        try {
          canSend = await accounts.reserveOtpSend(sql, phone, "recovery");
        } catch {
          return sendJson(res, 503, { error: "Could not apply WhatsApp verification limits. Check the Neon database schema." });
        }
        if (canSend) {
          const error = await sendCode(phone);
          if (error) return sendJson(res, 502, { error });
        }
      }
      return sendJson(res, 200, { sent: true, message: "If the number is registered, a verification code was sent to WhatsApp." });
    }

    if (!validPassword(body.password)) return sendJson(res, 400, { error: "Choose a password with at least 12 characters." });
    const code = String(body.code || "");
    if (!validVerificationCode(code)) return sendJson(res, 400, { error: "Enter the WhatsApp verification code." });
    let recoveryVerified;
    try {
      recoveryVerified = await verifyCode(phone, code);
    } catch {
      return sendJson(res, 502, { error: "Could not verify the WhatsApp code. Check the Twilio Verify Service and try again." });
    }
    if (!recoveryVerified) return sendJson(res, 400, { error: "The verification code is invalid or expired. Request a new code and try again." });

    const credentials = await hashPassword(body.password);
    try {
      const updated = await accounts.updateAdminPassword(sql, {
        phone,
        passwordSalt: credentials.salt,
        passwordHash: credentials.hash
      });
      if (!updated.length) return sendJson(res, 400, { error: "The phone number or verification code is incorrect." });
      return sendJson(res, 200, { updated: true, message: "Password updated. Sign in with your new password." });
    } catch {
      return sendJson(res, 503, { error: "Could not update the administrator password. Try again." });
    }
  }

  if (!hasSessionSecret()) {
    return sendJson(res, 503, { error: "LIBRARY_SESSION_SECRET must be set to a random value of at least 32 characters." });
  }
  return sendJson(res, 400, { error: "Unknown account action." });
};
