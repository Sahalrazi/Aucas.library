const { promisify } = require("node:util");
const { randomBytes, scrypt, timingSafeEqual } = require("node:crypto");

const scryptAsync = promisify(scrypt);
const passwordLength = 64;

async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = await scryptAsync(password, salt, passwordLength);
  return { salt, hash: hash.toString("hex") };
}

async function verifyPassword(password, salt, storedHash) {
  const expected = Buffer.from(storedHash || "0".repeat(passwordLength * 2), "hex");
  const actual = await scryptAsync(password, salt || "0".repeat(32), passwordLength);
  return expected.length === passwordLength && timingSafeEqual(actual, expected);
}

module.exports = { hashPassword, verifyPassword };
