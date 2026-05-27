const crypto = require("crypto");

const { query } = require("./db");

const EMAIL_VERIFICATION_TTL_HOURS = 24;

function hashVerificationToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function addHours(date, hours) {
  return new Date(date.getTime() + hours * 60 * 60 * 1000);
}

async function createEmailVerificationToken({ user, baseUrl }) {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashVerificationToken(rawToken);
  const expiresAt = addHours(new Date(), EMAIL_VERIFICATION_TTL_HOURS);

  await query(
    `
      INSERT INTO email_verification_tokens (user_id, token_hash, expires_at)
      VALUES ($1, $2, $3)
    `,
    [user.id, tokenHash, expiresAt]
  );

  return {
    verifyUrl: `${baseUrl}/verify-email?token=${encodeURIComponent(rawToken)}`,
    expiresAt
  };
}

async function verifyEmailWithToken(token) {
  if (!token) {
    throw new Error("Verification token is missing.");
  }

  const tokenHash = hashVerificationToken(token);

  const result = await query(
    `
      SELECT
        evt.id,
        evt.user_id,
        evt.expires_at,
        evt.used_at,
        u.email
      FROM email_verification_tokens evt
      JOIN users u ON u.id = evt.user_id
      WHERE evt.token_hash = $1
      LIMIT 1
    `,
    [tokenHash]
  );

  const record = result.rows[0];

  if (!record) {
    throw new Error("Verification link is invalid or expired.");
  }

  if (record.used_at) {
    throw new Error("Verification link has already been used.");
  }

  if (new Date(record.expires_at).getTime() < Date.now()) {
    throw new Error("Verification link is invalid or expired.");
  }

  await query(
    `
      UPDATE users
      SET email_verified_at = NOW()
      WHERE id = $1
    `,
    [record.user_id]
  );

  await query(
    `
      UPDATE email_verification_tokens
      SET used_at = NOW()
      WHERE id = $1
    `,
    [record.id]
  );

  return {
    userId: record.user_id,
    email: record.email
  };
}

module.exports = {
  createEmailVerificationToken,
  verifyEmailWithToken,
  hashVerificationToken
};
