const crypto = require("crypto");

function ensureCsrfToken(req) {
  if (!req.session) {
    req.session = {};
  }

  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(24).toString("hex");
  }

  return req.session.csrfToken;
}

function csrfInput(req) {
  const token = ensureCsrfToken(req);
  return `<input type="hidden" name="_csrf" value="${token}">`;
}

function csrfToken(req) {
  return ensureCsrfToken(req);
}

function requireCsrf(req, res, next) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
    ensureCsrfToken(req);
    return next();
  }

  const expected = req.session && req.session.csrfToken;
  const received = req.body && req.body._csrf ? req.body._csrf : req.get("x-csrf-token");

  if (expected && received && received === expected) {
    return next();
  }

  return res.status(403).send("Invalid or missing CSRF token.");
}

module.exports = {
  ensureCsrfToken,
  csrfInput,
  csrfToken,
  requireCsrf
};
