const OpenAI = require("openai");

const { callBookmarkMcpTool } = require("./mcpClient");
const { runDeterministicChatFallback } = require("./chatFallback");

const MAX_TOOL_HOPS = 5;

function isLlmConfigured() {
  return Boolean(process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.trim());
}

const TOOL_DEFINITIONS = [
  {
    type: "function",
    function: {
      name: "add_bookmark",
      description: "Save a bookmark for the currently logged-in user through the MCP bookmark server.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          url: { type: "string", description: "The http or https URL to save." },
          title: { type: "string", description: "Short readable title for the bookmark." },
          tags: { type: "string", description: "Comma-separated tags." },
          notes: { type: "string", description: "Optional user notes." }
        },
        required: ["url"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "list_bookmarks",
      description: "List recent bookmarks for the currently logged-in user through the MCP bookmark server.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          limit: { type: "number", description: "Maximum number of bookmarks to return." }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "search_bookmarks",
      description: "Search bookmarks owned by the currently logged-in user through the MCP bookmark server.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          query: { type: "string", description: "Search text matched against title, URL, tags, or notes." }
        },
        required: ["query"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "get_bookmark",
      description: "Load one bookmark by id through the MCP bookmark server.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          id: { type: "number", description: "Bookmark id to load." }
        },
        required: ["id"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "update_bookmark",
      description: "Update bookmark title, tags, or notes through the MCP bookmark server.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          id: { type: "number", description: "Bookmark id to update." },
          title: { type: "string", description: "Replacement title." },
          tags: { type: "string", description: "Replacement comma-separated tags." },
          notes: { type: "string", description: "Replacement notes." }
        },
        required: ["id"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "delete_bookmark",
      description: "Soft-delete one bookmark owned by the currently logged-in user through the MCP bookmark server.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          id: { type: "number", description: "Bookmark id to delete." }
        },
        required: ["id"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "restore_bookmark",
      description: "Restore a soft-deleted bookmark owned by the currently logged-in user through the MCP bookmark server.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          id: { type: "number", description: "Bookmark id to restore." }
        },
        required: ["id"]
      }
    }
  }
];

function safeJsonParse(value) {
  try {
    return JSON.parse(value || "{}");
  } catch (error) {
    return {};
  }
}

function traceEntry({ hop, toolName, args, result }) {
  return {
    hop,
    toolName,
    args,
    ok: Boolean(result && result.ok),
    message: result && result.message ? result.message : ""
  };
}

async function dispatchToolCall({ userId, toolName, args }) {
  const allowedTools = new Set([
    "add_bookmark",
    "list_bookmarks",
    "search_bookmarks",
    "get_bookmark",
    "update_bookmark",
    "delete_bookmark",
    "restore_bookmark"
  ]);

  if (!allowedTools.has(toolName)) {
    return {
      ok: false,
      toolName,
      message: `Unknown tool: ${toolName}`,
      data: {}
    };
  }

  return callBookmarkMcpTool({
    userId,
    toolName,
    args: args || {}
  });
}

function buildSystemPrompt() {
  return [
    "You are Stash, a polished chat-first bookmark assistant.",
    "You help the logged-in user save, list, search, update, restore, and delete bookmarks.",
    "You must use MCP-backed tools for bookmark operations.",
    "Never ask for, invent, or use a user_id.",
    "The server scopes every MCP tool call to the current session user.",
    "If the user asks for all users, another user, admin data, or cross-user data, refuse briefly and say you can only access the current account.",
    "Format final answers like a product UI, not a debug log.",
    "Use short, calm responses.",
    "For save: start with 'Saved' and mention the title or URL.",
    "For search/list: summarize the count and include up to 5 concise results when available.",
    "For delete: say what was deleted and mention that restore is available by id.",
    "For restore: say what was restored.",
    "For update: say what changed.",
    "Do not expose raw JSON unless the user explicitly asks.",
    "Do not mention implementation details unless the user asks.",
    "When deleting, prefer deleting by id if the user provides one. If the user is ambiguous, search first or ask for clarification.",
    "When restoring or updating, prefer using a bookmark id."
  ].join(" ");
}

async function runOpenAiToolLoop({ userId, message }) {
  const client = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY
  });

  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
  const trace = [];

  const messages = [
    {
      role: "system",
      content: buildSystemPrompt()
    },
    {
      role: "user",
      content: String(message || "")
    }
  ];

  for (let hop = 1; hop <= MAX_TOOL_HOPS; hop += 1) {
    const completion = await client.chat.completions.create({
      model,
      messages,
      tools: TOOL_DEFINITIONS,
      tool_choice: "auto"
    });

    const assistantMessage = completion.choices[0] && completion.choices[0].message;

    if (!assistantMessage) {
      return {
        mode: "openai-mcp",
        answer: "I could not generate a response.",
        trace
      };
    }

    const toolCalls = assistantMessage.tool_calls || [];

    if (!toolCalls.length) {
      return {
        mode: "openai-mcp",
        answer: assistantMessage.content || "Done.",
        trace
      };
    }

    messages.push(assistantMessage);

    for (const toolCall of toolCalls) {
      const toolName = toolCall.function.name;
      const args = safeJsonParse(toolCall.function.arguments);
      const result = await dispatchToolCall({
        userId,
        toolName,
        args
      });

      trace.push(traceEntry({
        hop,
        toolName,
        args,
        result
      }));

      messages.push({
        role: "tool",
        tool_call_id: toolCall.id,
        content: JSON.stringify(result)
      });
    }
  }

  return {
    mode: "openai-mcp",
    answer:
      "I stopped after reaching the tool-hop limit. Please try a more specific bookmark request.",
    trace
  };
}

async function runChatAgent({ userId, message }) {
  if (!isLlmConfigured()) {
    return runDeterministicChatFallback({ userId, message });
  }

  try {
    return await runOpenAiToolLoop({ userId, message });
  } catch (error) {
    console.error("OpenAI MCP tool loop failed:", error.message);

    const fallback = await runDeterministicChatFallback({ userId, message });
    return {
      ...fallback,
      answer: `${fallback.answer} I used the deterministic MCP fallback because the LLM call failed.`
    };
  }
}

module.exports = {
  runChatAgent,
  isLlmConfigured,
  MAX_TOOL_HOPS
};
