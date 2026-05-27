const { runSql, closePool, hasDatabaseUrl } = require("../src/db");
const { SCHEMA_SQL } = require("../src/schema");

const RESET_SQL = `
TRUNCATE TABLE
  email_events,
  tool_events,
  email_verification_tokens,
  password_reset_tokens,
  bookmarks,
  users
RESTART IDENTITY CASCADE;
`;

async function main() {
  if (!hasDatabaseUrl()) {
    console.error("DATABASE_URL is not configured. Cannot reset the database.");
    process.exitCode = 1;
    return;
  }

  await runSql(RESET_SQL);
  await runSql(SCHEMA_SQL);

  console.log("Database reset complete. All app data has been cleared and the schema is ready.");
}

main()
  .catch((error) => {
    console.error("Database reset failed:");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
