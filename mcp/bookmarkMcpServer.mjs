import { createRequire } from "module";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const require = createRequire(import.meta.url);

const {
  addBookmarkTool,
  listBookmarksTool,
  searchBookmarksTool,
  getBookmarkTool,
  updateBookmarkTool,
  deleteBookmarkTool,
  restoreBookmarkTool
} = require("../src/bookmarkTools.js");

function trustedUserId() {
  const value = Number(process.env.STASH_MCP_USER_ID);

  if (!Number.isInteger(value) || value <= 0) {
    throw new Error("STASH_MCP_USER_ID is required for bookmark MCP tools.");
  }

  return value;
}

function mcpResponse(result) {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(result)
      }
    ]
  };
}

async function runTool(toolName, handler) {
  try {
    const result = await handler();
    return mcpResponse(result);
  } catch (error) {
    return mcpResponse({
      ok: false,
      toolName,
      message: error.message,
      data: {}
    });
  }
}

const server = new McpServer({
  name: "stash-bookmark-mcp-server",
  version: "0.1.0"
});

server.tool(
  "add_bookmark",
  "Save a bookmark for the current server-scoped user.",
  {
    url: z.string().describe("The http or https URL to save."),
    title: z.string().optional().describe("Readable title for the bookmark."),
    tags: z.union([z.string(), z.array(z.string())]).optional().describe("Tags as a comma string or array."),
    notes: z.string().optional().describe("Optional notes.")
  },
  async (args) =>
    runTool("add_bookmark", () =>
      addBookmarkTool({
        userId: trustedUserId(),
        args: {
          ...args,
          source: "chat"
        }
      })
    )
);

server.tool(
  "list_bookmarks",
  "List recent bookmarks for the current server-scoped user.",
  {
    limit: z.number().optional().describe("Maximum number of bookmarks to return.")
  },
  async (args) =>
    runTool("list_bookmarks", () =>
      listBookmarksTool({
        userId: trustedUserId(),
        args
      })
    )
);

server.tool(
  "search_bookmarks",
  "Search bookmarks for the current server-scoped user.",
  {
    query: z.string().describe("Search text matched against title, URL, tags, or notes.")
  },
  async (args) =>
    runTool("search_bookmarks", () =>
      searchBookmarksTool({
        userId: trustedUserId(),
        args
      })
    )
);

server.tool(
  "get_bookmark",
  "Get one bookmark by id for the current server-scoped user.",
  {
    id: z.number().describe("Bookmark id.")
  },
  async (args) =>
    runTool("get_bookmark", () =>
      getBookmarkTool({
        userId: trustedUserId(),
        args
      })
    )
);

server.tool(
  "update_bookmark",
  "Update title, tags, or notes for one active bookmark owned by the current server-scoped user.",
  {
    id: z.number().describe("Bookmark id."),
    title: z.string().optional().describe("New bookmark title."),
    tags: z.union([z.string(), z.array(z.string())]).optional().describe("Replacement tags."),
    notes: z.string().optional().describe("Replacement notes.")
  },
  async (args) =>
    runTool("update_bookmark", () =>
      updateBookmarkTool({
        userId: trustedUserId(),
        args
      })
    )
);

server.tool(
  "delete_bookmark",
  "Soft-delete one bookmark owned by the current server-scoped user.",
  {
    id: z.number().describe("Bookmark id to delete.")
  },
  async (args) =>
    runTool("delete_bookmark", () =>
      deleteBookmarkTool({
        userId: trustedUserId(),
        args
      })
    )
);

server.tool(
  "restore_bookmark",
  "Restore one soft-deleted bookmark owned by the current server-scoped user.",
  {
    id: z.number().describe("Bookmark id to restore.")
  },
  async (args) =>
    runTool("restore_bookmark", () =>
      restoreBookmarkTool({
        userId: trustedUserId(),
        args
      })
    )
);

const transport = new StdioServerTransport();
await server.connect(transport);
