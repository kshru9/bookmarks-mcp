const { runSql, closePool, hasDatabaseUrl } = require("../src/db");
const { SCHEMA_SQL } = require("../src/schema");

async function main() {
  if (!hasDatabaseUrl()) {
    console.error("DATABASE_URL is not configured. Cannot initialize schema.");
    process.exitCode = 1;
    return;
  }

  await runSql(SCHEMA_SQL);
  console.log("Database schema is ready.");
}

main()
  .catch((error) => {
    console.error("Database schema initialization failed:");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
