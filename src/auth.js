const bcrypt = require("bcryptjs");

const { query } = require("./db");

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validatePassword(password) {
  return typeof password === "string" && password.length >= 8;
}

async function createUser({ email, password }) {
  const normalizedEmail = normalizeEmail(email);

  if (!validateEmail(normalizedEmail)) {
    throw new Error("Enter a valid email address.");
  }

  if (!validatePassword(password)) {
    throw new Error("Password must be at least 8 characters.");
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const result = await query(
    `
      INSERT INTO users (email, password_hash)
      VALUES ($1, $2)
      RETURNING id, email, created_at, email_verified_at
    `,
    [normalizedEmail, passwordHash]
  );

  return result.rows[0];
}

async function getUserByEmail(email) {
  const normalizedEmail = normalizeEmail(email);

  const result = await query(
    `
      SELECT id, email, password_hash, created_at, email_verified_at
      FROM users
      WHERE email = $1
    `,
    [normalizedEmail]
  );

  return result.rows[0] || null;
}

async function getUserById(userId) {
  if (!userId) return null;

  const result = await query(
    `
      SELECT id, email, created_at, email_verified_at
      FROM users
      WHERE id = $1
    `,
    [userId]
  );

  return result.rows[0] || null;
}

async function verifyLogin({ email, password }) {
  const user = await getUserByEmail(email);

  if (!user) {
    return null;
  }

  const matches = await bcrypt.compare(String(password || ""), user.password_hash);

  if (!matches) {
    return null;
  }

  return {
    id: user.id,
    email: user.email,
    created_at: user.created_at,
    email_verified_at: user.email_verified_at
  };
}

async function updateUserPassword({ userId, password }) {
  if (!validatePassword(password)) {
    throw new Error("Password must be at least 8 characters.");
  }

  const passwordHash = await bcrypt.hash(password, 12);

  await query(
    `
      UPDATE users
      SET password_hash = $1
      WHERE id = $2
    `,
    [passwordHash, userId]
  );
}

module.exports = {
  normalizeEmail,
  createUser,
  getUserByEmail,
  getUserById,
  verifyLogin,
  updateUserPassword
};
