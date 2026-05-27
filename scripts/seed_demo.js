const bcrypt = require("bcryptjs");

const { query, closePool, hasDatabaseUrl } = require("../src/db");
const { SCHEMA_SQL } = require("../src/schema");

const DEMO_PASSWORD = "password123";

async function upsertUser(email) {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);

  const result = await query(
    `
      INSERT INTO users (email, password_hash, welcome_email_sent_at)
      VALUES ($1, $2, NOW())
      ON CONFLICT (email)
      DO UPDATE SET email = EXCLUDED.email
      RETURNING id, email
    `,
    [email, passwordHash]
  );

  return result.rows[0];
}

async function insertBookmark({ userId, url, title, tags, notes }) {
  await query(
    `
      INSERT INTO bookmarks (user_id, url, title, tags, notes, source)
      SELECT $1, $2, $3, $4, $5, 'seed'
      WHERE NOT EXISTS (
        SELECT 1
        FROM bookmarks
        WHERE user_id = $1
          AND url = $2
          AND deleted_at IS NULL
      )
    `,
    [userId, url, title, tags, notes]
  );
}

async function main() {
  if (!hasDatabaseUrl()) {
    console.error("DATABASE_URL is not configured. Cannot seed demo data.");
    process.exitCode = 1;
    return;
  }

  await query(SCHEMA_SQL);

  const alice = await upsertUser("demo-alice@example.com");
  const bob = await upsertUser("demo-bob@example.com");

  await insertBookmark({
    userId: alice.id,
    url: "https://modelcontextprotocol.io/",
    title: "Model Context Protocol",
    tags: "ai, mcp, tools",
    notes: "Reference for tool-connected AI applications."
  });

  await insertBookmark({
    userId: alice.id,
    url: "https://www.postgresql.org/docs/",
    title: "PostgreSQL Documentation",
    tags: "postgres, database, docs",
    notes: "Database docs for schema and SQL behavior."
  });

  await insertBookmark({
    userId: bob.id,
    url: "https://devcenter.heroku.com/",
    title: "Heroku Dev Center",
    tags: "heroku, deployment",
    notes: "Deployment and platform documentation."
  });

  console.log("Demo data ready.");
  console.log("Alice login: demo-alice@example.com / password123");
  console.log("Bob login:   demo-bob@example.com / password123");
}

main()
  .catch((error) => {
    console.error("Demo seed failed:");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
