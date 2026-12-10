const { neon } = require("@neondatabase/serverless");

function getSql(connectionString) {
  return neon(connectionString);
}

module.exports = { getSql };
