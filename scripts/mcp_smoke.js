const { query, closePool, hasDatabaseUrl } = require("../src/db");
const { SCHEMA_SQL } = require("../src/schema");
const { callBookmarkMcpTool, listBookmarkMcpTools } = require("../src/mcpClient");

const EMAIL = process.env.MCP_SMOKE_USER_EMAIL || "demo-alice@example.com";

async function findUserId(email) {
  const result = await query(
    `
      SELECT id, email
      FROM users
      WHERE email = $1
      LIMIT 1
    `,
    [email]
  );

  return result.rows[0] || null;
}

async function main() {
  if (!hasDatabaseUrl()) {
    console.error("DATABASE_URL is not configured. Cannot run MCP smoke test.");
    process.exitCode = 1;
    return;
  }

  await query(SCHEMA_SQL);

  const user = await findUserId(EMAIL);

  if (!user) {
    console.error(`User ${EMAIL} not found. Run npm run seed first or sign up that user.`);
    process.exitCode = 1;
    return;
  }

  const listedTools = await listBookmarkMcpTools();
  console.log("MCP tools available:");
  console.log((listedTools.tools || []).map((tool) => tool.name).join(", "));

  const addResult = await callBookmarkMcpTool({
    userId: user.id,
    toolName: "add_bookmark",
    args: {
      url: "https://example.com/mcp-smoke",
      title: "MCP Smoke Test",
      tags: "mcp, smoke",
      notes: "Created by npm run mcp:smoke"
    }
  });

  console.log("add_bookmark:", addResult.message);

  const searchResult = await callBookmarkMcpTool({
    userId: user.id,
    toolName: "search_bookmarks",
    args: {
      query: "mcp smoke"
    }
  });

  console.log("search_bookmarks:", searchResult.message);

  const bookmarks = searchResult.ok ? searchResult.data.bookmarks || [] : [];

  if (!bookmarks.length) {
    console.error("MCP smoke test failed: search did not return the added bookmark.");
    process.exitCode = 1;
    return;
  }

  const deleteResult = await callBookmarkMcpTool({
    userId: user.id,
    toolName: "delete_bookmark",
    args: {
      id: bookmarks[0].id
    }
  });

  console.log("delete_bookmark:", deleteResult.message);

  const restoreResult = await callBookmarkMcpTool({
    userId: user.id,
    toolName: "restore_bookmark",
    args: {
      id: bookmarks[0].id
    }
  });

  console.log("restore_bookmark:", restoreResult.message);

  console.log("MCP smoke test completed.");
}

main()
  .catch((error) => {
    console.error("MCP smoke test failed:");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
