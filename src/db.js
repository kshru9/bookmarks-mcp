require("./env");

const { Pool } = require("pg");

function hasDatabaseUrl() {
  return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim());
}

function shouldUseSsl() {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.DATABASE_SSL === "true" ||
    process.env.DATABASE_SSL === "require"
  );
}

const pool = hasDatabaseUrl()
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: shouldUseSsl() ? { rejectUnauthorized: false } : false
    })
  : null;

async function query(text, params) {
  if (!pool) {
    throw new Error("DATABASE_URL is not configured.");
  }

  return pool.query(text, params);
}

async function runSql(sql) {
  if (!pool) {
    throw new Error("DATABASE_URL is not configured.");
  }

  return pool.query(sql);
}

async function checkDatabase() {
  if (!pool) {
    return {
      configured: false,
      ok: false,
      message: "DATABASE_URL is not set."
    };
  }

  try {
    await pool.query("SELECT 1");
    return {
      configured: true,
      ok: true,
      message: "Database connection succeeded."
    };
  } catch (error) {
    return {
      configured: true,
      ok: false,
      message: error.message
    };
  }
}

async function closePool() {
  if (pool) {
    await pool.end();
  }
}

module.exports = {
  pool,
  query,
  runSql,
  checkDatabase,
  closePool,
  hasDatabaseUrl
};
