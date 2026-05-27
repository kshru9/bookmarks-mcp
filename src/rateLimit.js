function createRateLimiter({ windowMs, max, keyPrefix, keyGenerator }) {
  const hits = new Map();

  return function rateLimiter(req, res, next) {
    const now = Date.now();
    const key = `${keyPrefix}:${keyGenerator(req)}`;
    const current = hits.get(key) || { count: 0, resetAt: now + windowMs };

    if (current.resetAt <= now) {
      current.count = 0;
      current.resetAt = now + windowMs;
    }

    current.count += 1;
    hits.set(key, current);

    if (current.count > max) {
      const retryAfterSeconds = Math.ceil((current.resetAt - now) / 1000);
      res.setHeader("Retry-After", String(retryAfterSeconds));

      return res.status(429).send("Too many attempts. Please wait and try again.");
    }

    return next();
  };
}

function ip(req) {
  return req.ip || req.connection.remoteAddress || "unknown-ip";
}

function emailKey(req) {
  const email = req.body && req.body.email ? String(req.body.email).toLowerCase().trim() : "no-email";
  return `${ip(req)}:${email}`;
}

const signupLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 8,
  keyPrefix: "signup",
  keyGenerator: emailKey
});

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyPrefix: "login",
  keyGenerator: emailKey
});

const passwordResetLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  keyPrefix: "password-reset",
  keyGenerator: emailKey
});

const chatLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 20,
  keyPrefix: "chat",
  keyGenerator: (req) => {
    const userId = req.currentUser ? req.currentUser.id : "anon";
    return `${ip(req)}:${userId}`;
  }
});

module.exports = {
  signupLimiter,
  loginLimiter,
  passwordResetLimiter,
  chatLimiter
};
