const crypto = require("crypto");

const target = (process.env.SMOKE_URL || process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const email = process.env.SMOKE_EMAIL || `smoke-${Date.now()}-${crypto.randomBytes(3).toString("hex")}@example.com`;
const password = process.env.SMOKE_PASSWORD || "password123";

let cookieJar = "";

function updateCookies(response) {
  const setCookie = response.headers.get("set-cookie");

  if (!setCookie) return;

  const cookie = setCookie.split(";")[0];

  if (!cookieJar) {
    cookieJar = cookie;
    return;
  }

  const name = cookie.split("=")[0];
  const parts = cookieJar
    .split("; ")
    .filter((item) => item && !item.startsWith(`${name}=`));

  parts.push(cookie);
  cookieJar = parts.join("; ");
}

async function request(path, options = {}) {
  const headers = {
    ...(options.headers || {})
  };

  if (cookieJar) {
    headers.Cookie = cookieJar;
  }

  const response = await fetch(`${target}${path}`, {
    redirect: "manual",
    ...options,
    headers
  });

  updateCookies(response);

  const text = await response.text();

  return { response, text };
}

function extractCsrf(html) {
  const match = html.match(/name="_csrf"\s+value="([^"]+)"/);

  if (!match) {
    throw new Error("Could not find CSRF token in HTML.");
  }

  return match[1];
}

function formBody(values) {
  return new URLSearchParams(values).toString();
}

async function main() {
  console.log(`Smoke target: ${target}`);

  const health = await request("/health");
  console.log(`health: ${health.response.status}`);

  if (!health.response.ok) {
    throw new Error("Health check failed.");
  }

  const signupPage = await request("/signup");
  const signupCsrf = extractCsrf(signupPage.text);

  const signup = await request("/signup", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: formBody({
      _csrf: signupCsrf,
      email,
      password
    })
  });

  console.log(`signup: ${signup.response.status}`);

  if (![302, 303].includes(signup.response.status)) {
    throw new Error("Signup did not redirect.");
  }

  const appPage = await request("/app");
  console.log(`app: ${appPage.response.status}`);

  if (!appPage.response.ok || !appPage.text.includes(email)) {
    throw new Error("App page did not load after signup.");
  }

  const chatCsrf = extractCsrf(appPage.text);

  const chat = await request("/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: formBody({
      _csrf: chatCsrf,
      message: "Save https://example.com under tag smoke"
    })
  });

  console.log(`chat: ${chat.response.status}`);

  if (!chat.response.ok || !chat.text.includes("add_bookmark")) {
    throw new Error("Chat add_bookmark flow did not complete.");
  }

  console.log(`Smoke user: ${email}`);
  console.log("Deployed smoke completed.");
}

main().catch((error) => {
  console.error("Deployed smoke failed:");
  console.error(error);
  process.exitCode = 1;
});
