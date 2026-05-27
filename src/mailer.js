try {
  require("./env");
} catch (error) {
  require("dotenv").config();
}

const { Resend } = require("resend");

const { query } = require("./db");

const DEFAULT_RESEND_FROM = "Stash <onboarding@resend.dev>";

function getResendFrom() {
  const configured = String(process.env.RESEND_FROM || "").trim();

  if (configured) {
    return configured;
  }

  if (process.env.NODE_ENV === "production") {
    return "";
  }

  return DEFAULT_RESEND_FROM;
}

function isEmailConfigured() {
  const apiKey = String(process.env.RESEND_API_KEY || "").trim();
  const from = getResendFrom();

  if (!apiKey) {
    return false;
  }

  if (process.env.NODE_ENV === "production") {
    return Boolean(from);
  }

  return true;
}

async function recordEmailEvent({ userId = null, type, recipient, status, providerId = null, error = null }) {
  try {
    await query(
      `
        INSERT INTO email_events (user_id, type, recipient, status, provider_id, error)
        VALUES ($1, $2, $3, $4, $5, $6)
      `,
      [userId, type, recipient, status, providerId, error]
    );
  } catch (logError) {
    console.error("Failed to record email event:", logError.message);
  }
}

async function sendEmail({ userId = null, type, to, subject, html, text }) {
  const recipient = String(to || "").trim().toLowerCase();

  if (!recipient) {
    await recordEmailEvent({
      userId,
      type,
      recipient: "",
      status: "failed",
      error: "Missing recipient."
    });

    return { status: "failed", error: "Missing recipient." };
  }

  if (!isEmailConfigured()) {
    console.log(`[email skipped] ${type} -> ${recipient}`);

    const reason = !String(process.env.RESEND_API_KEY || "").trim()
      ? "RESEND_API_KEY is not configured."
      : process.env.NODE_ENV === "production" && !String(process.env.RESEND_FROM || "").trim()
        ? "RESEND_FROM is not configured."
        : "Email delivery is not configured.";

    await recordEmailEvent({
      userId,
      type,
      recipient,
      status: "skipped",
      error: reason
    });

    return { status: "skipped", error: reason };
  }

  try {
    const resend = new Resend(process.env.RESEND_API_KEY);
    const from = getResendFrom();

    if (!from) {
      const errorMessage = "RESEND_FROM is not configured.";

      await recordEmailEvent({
        userId,
        type,
        recipient,
        status: "failed",
        error: errorMessage
      });

      return { status: "failed", error: errorMessage };
    }

    const { data, error } = await resend.emails.send({
      from,
      to: [recipient],
      subject,
      html,
      text
    });

    if (error) {
      const message = typeof error === "string" ? error : JSON.stringify(error);

      await recordEmailEvent({
        userId,
        type,
        recipient,
        status: "failed",
        error: message
      });

      return { status: "failed", error: message };
    }

    await recordEmailEvent({
      userId,
      type,
      recipient,
      status: "sent",
      providerId: data && data.id ? data.id : null
    });

    return { status: "sent", providerId: data && data.id ? data.id : null };
  } catch (error) {
    await recordEmailEvent({
      userId,
      type,
      recipient,
      status: "failed",
      error: error.message
    });

    return { status: "failed", error: error.message };
  }
}

async function sendWelcomeEmail({ user }) {
  return sendEmail({
    userId: user.id,
    type: "welcome",
    to: user.email,
    subject: "Welcome to Stash",
    text:
      "Welcome to Stash. Your account is ready. You can now save and manage bookmarks through your personal workspace.",
    html: `
      <h1>Welcome to Stash</h1>
      <p>Your account is ready.</p>
      <p>Stash will help you save, search, and manage bookmarks through a chat-first workspace.</p>
    `
  });
}

async function sendPasswordResetEmail({ user, resetUrl, expiresAt }) {
  return sendEmail({
    userId: user.id,
    type: "password_reset",
    to: user.email,
    subject: "Reset your Stash password",
    text:
      `Use this link to reset your Stash password: ${resetUrl}\n\n` +
      `This link expires at ${expiresAt.toISOString()}. If you did not request this, you can ignore this email.`,
    html: `
      <h1>Reset your Stash password</h1>
      <p>Use the link below to reset your password:</p>
      <p><a href="${resetUrl}">Reset password</a></p>
      <p>This link expires at ${expiresAt.toISOString()}.</p>
      <p>If you did not request this, you can ignore this email.</p>
    `
  });
}

async function sendEmailVerificationEmail({ user, verifyUrl, expiresAt }) {
  return sendEmail({
    userId: user.id,
    type: "email_verification",
    to: user.email,
    subject: "Verify your Stash email",
    text:
      `Use this link to verify your Stash email: ${verifyUrl}\n\n` +
      `This link expires at ${expiresAt.toISOString()}.`,
    html: `
      <h1>Verify your Stash email</h1>
      <p>Use the link below to verify your email address:</p>
      <p><a href="${verifyUrl}">Verify email</a></p>
      <p>This link expires at ${expiresAt.toISOString()}.</p>
    `
  });
}

module.exports = {
  isEmailConfigured,
  sendWelcomeEmail,
  sendPasswordResetEmail,
  sendEmailVerificationEmail,
  sendEmail,
  recordEmailEvent
};
