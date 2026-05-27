const path = require("path");

function parseMcpToolResult(rawResult, toolName) {
  const content = rawResult && Array.isArray(rawResult.content) ? rawResult.content : [];
  const textItem = content.find((item) => item && item.type === "text" && typeof item.text === "string");

  if (!textItem) {
    return {
      ok: false,
      toolName,
      message: "MCP tool returned no text content.",
      data: {}
    };
  }

  try {
    return JSON.parse(textItem.text);
  } catch (error) {
    return {
      ok: false,
      toolName,
      message: "MCP tool returned invalid JSON.",
      data: {
        rawText: textItem.text
      }
    };
  }
}

async function callBookmarkMcpTool({ userId, toolName, args = {} }) {
  const numericUserId = Number(userId);

  if (!Number.isInteger(numericUserId) || numericUserId <= 0) {
    return {
      ok: false,
      toolName,
      message: "Valid logged-in user is required for MCP tool call.",
      data: {}
    };
  }

  const [{ Client }, { StdioClientTransport }] = await Promise.all([
    import("@modelcontextprotocol/sdk/client/index.js"),
    import("@modelcontextprotocol/sdk/client/stdio.js")
  ]);

  const serverPath = path.join(__dirname, "..", "mcp", "bookmarkMcpServer.mjs");

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    env: {
      ...process.env,
      STASH_MCP_USER_ID: String(numericUserId)
    }
  });

  const client = new Client(
    {
      name: "stash-web-mcp-client",
      version: "0.1.0"
    },
    {
      capabilities: {}
    }
  );

  try {
    await client.connect(transport);

    const result = await client.callTool({
      name: toolName,
      arguments: args || {}
    });

    return parseMcpToolResult(result, toolName);
  } finally {
    if (typeof client.close === "function") {
      await client.close();
    } else if (typeof transport.close === "function") {
      await transport.close();
    }
  }
}

async function listBookmarkMcpTools() {
  const [{ Client }, { StdioClientTransport }] = await Promise.all([
    import("@modelcontextprotocol/sdk/client/index.js"),
    import("@modelcontextprotocol/sdk/client/stdio.js")
  ]);

  const serverPath = path.join(__dirname, "..", "mcp", "bookmarkMcpServer.mjs");

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    env: {
      ...process.env,
      STASH_MCP_USER_ID: "1"
    }
  });

  const client = new Client(
    {
      name: "stash-web-mcp-client",
      version: "0.1.0"
    },
    {
      capabilities: {}
    }
  );

  try {
    await client.connect(transport);
    return client.listTools();
  } finally {
    if (typeof client.close === "function") {
      await client.close();
    } else if (typeof transport.close === "function") {
      await transport.close();
    }
  }
}

module.exports = {
  callBookmarkMcpTool,
  listBookmarkMcpTools
};
