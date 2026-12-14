const requiredEnvironment = [
  "TWILIO_ACCOUNT_SID",
  "TWILIO_AUTH_TOKEN",
  "TWILIO_VERIFY_SERVICE_SID"
];

function missingTwilioEnvironment() {
  return requiredEnvironment.filter(name => !process.env[name]);
}

async function requestVerify(resource, parameters) {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const serviceSid = process.env.TWILIO_VERIFY_SERVICE_SID;
  const endpoint = `https://verify.twilio.com/v2/Services/${encodeURIComponent(serviceSid)}/${resource}`;
  const authorization = Buffer.from(`${accountSid}:${authToken}`).toString("base64");
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Basic ${authorization}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams(parameters),
    signal: AbortSignal.timeout(10_000)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`Twilio Verify request failed (${response.status}). Check the Verify Service and WhatsApp channel configuration.`);
  }
  return result;
}

async function sendWhatsAppCode(phone) {
  await requestVerify("Verifications", { To: phone, Channel: "whatsapp" });
}

async function checkWhatsAppCode(phone, code) {
  const result = await requestVerify("VerificationCheck", { To: phone, Code: code });
  return result.status === "approved";
}

module.exports = { missingTwilioEnvironment, sendWhatsAppCode, checkWhatsAppCode };
