const crypto = require("crypto");

const { query } = require("./db");
const { getUserByEmail, updateUserPassword } = require("./auth");

const RESET_TOKEN_TTL_MINUTES = 30;

function hashResetToken(rawToken) {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * 60 * 1000);
}

async function createPasswordResetToken({ email, baseUrl }) {
  const user = await getUserByEmail(email);

  if (!user) {
    return {
      user: null,
      resetUrl: null,
      expiresAt: null
    };
  }

  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashResetToken(rawToken);
  const expiresAt = addMinutes(new Date(), RESET_TOKEN_TTL_MINUTES);

  await query(
    `
      INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
      VALUES ($1, $2, $3)
    `,
    [user.id, tokenHash, expiresAt]
  );

  const resetUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;

  return {
    user: {
      id: user.id,
      email: user.email
    },
    resetUrl,
    expiresAt
  };
}

async function resetPasswordWithToken({ token, password }) {
  if (!token) {
    throw new Error("Reset token is missing.");
  }

  const tokenHash = hashResetToken(token);

  const result = await query(
    `
      SELECT
        prt.id,
        prt.user_id,
        prt.expires_at,
        prt.used_at,
        u.email
      FROM password_reset_tokens prt
      JOIN users u ON u.id = prt.user_id
      WHERE prt.token_hash = $1
      LIMIT 1
    `,
    [tokenHash]
  );

  const resetRecord = result.rows[0];

  if (!resetRecord) {
    throw new Error("Reset link is invalid or expired.");
  }

  if (resetRecord.used_at) {
    throw new Error("Reset link has already been used.");
  }

  if (new Date(resetRecord.expires_at).getTime() < Date.now()) {
    throw new Error("Reset link is invalid or expired.");
  }

  await updateUserPassword({
    userId: resetRecord.user_id,
    password
  });

  await query(
    `
      UPDATE password_reset_tokens
      SET used_at = NOW()
      WHERE id = $1
    `,
    [resetRecord.id]
  );

  return {
    userId: resetRecord.user_id,
    email: resetRecord.email
  };
}

module.exports = {
  createPasswordResetToken,
  resetPasswordWithToken,
  hashResetToken
};
