const target = process.env.SMOKE_URL || process.env.APP_BASE_URL || "http://localhost:3000";

async function check(path) {
  const url = `${target.replace(/\/$/, "")}${path}`;
  const response = await fetch(url);
  const text = await response.text();

  console.log(`${response.status} ${url}`);

  if (!response.ok) {
    console.log(text.slice(0, 500));
    process.exitCode = 1;
  }

  return { response, text };
}

async function main() {
  await check("/health");
  await check("/");
}

main().catch((error) => {
  console.error("Smoke check failed:");
  console.error(error);
  process.exitCode = 1;
});
