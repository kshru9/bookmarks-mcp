const { callBookmarkMcpTool } = require("./mcpClient");

function extractFirstUrl(message) {
  const match = String(message || "").match(/https?:\/\/[^\s)]+/i);
  return match ? match[0] : null;
}

function hostnameTitle(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, "");
  } catch (error) {
    return "Saved bookmark";
  }
}

function extractTags(message) {
  const text = String(message || "");
  const match =
    text.match(/\bunder\s+(?:tag|tags)\s+(.+)$/i) ||
    text.match(/\btagged\s+(.+)$/i) ||
    text.match(/\bwith\s+(?:tag|tags)\s+(.+)$/i);

  if (!match) {
    return "";
  }

  return match[1]
    .replace(/[.!?]+$/g, "")
    .split(/\s*,\s*|\s+and\s+/i)
    .map((tag) => tag.trim().toLowerCase())
    .filter(Boolean)
    .join(", ");
}

function extractSearchQuery(message) {
  const text = String(message || "").trim();

  const patterns = [
    /what did i stash about\s+(.+)$/i,
    /what have i saved about\s+(.+)$/i,
    /search(?: my bookmarks)?(?: for)?\s+(.+)$/i,
    /find(?: my bookmarks)?(?: about| for)?\s+(.+)$/i,
    /show(?: me)?(?: bookmarks)?(?: about| for)?\s+(.+)$/i
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match && match[1]) {
      return match[1].replace(/[.!?]+$/g, "").trim();
    }
  }

  return "";
}

function extractDeleteQuery(message) {
  const text = String(message || "").trim();

  const idMatch = text.match(/\b(?:id|bookmark)\s*#?\s*(\d+)\b/i);
  if (idMatch) {
    return { id: Number(idMatch[1]), query: "" };
  }

  const url = extractFirstUrl(text);
  if (url) {
    return { id: null, query: url };
  }

  const match =
    text.match(/\bdelete\s+(.+)$/i) ||
    text.match(/\bremove\s+(.+)$/i);

  if (!match) {
    return { id: null, query: "" };
  }

  return {
    id: null,
    query: match[1].replace(/\bbookmark\b/gi, "").replace(/[.!?]+$/g, "").trim()
  };
}

function extractUpdateRequest(message) {
  const text = String(message || "").trim();
  const idMatch = text.match(/\b(?:id|bookmark)\s*#?\s*(\d+)\b/i);
  const id = idMatch ? Number(idMatch[1]) : null;

  if (!id || !/\b(update|change|rename|edit|add note|notes|tag)\b/i.test(text)) {
    return null;
  }

  const titleMatch =
    text.match(/\btitle\s+(?:to\s+)?["']?([^"']+)["']?$/i) ||
    text.match(/\brename(?: bookmark)?(?: id)?\s*\d+\s+(?:to\s+)?["']?([^"']+)["']?/i);

  const notesMatch =
    text.match(/\bnotes?\s+(?:to\s+)?["']?([^"']+)["']?$/i) ||
    text.match(/\badd note\s+["']?([^"']+)["']?/i);

  const tagsMatch = text.match(/\btags?\s+(?:to\s+)?["']?([^"']+)["']?$/i);

  return {
    id,
    title: titleMatch ? titleMatch[1].trim() : undefined,
    notes: notesMatch ? notesMatch[1].trim() : undefined,
    tags: tagsMatch ? tagsMatch[1].trim() : undefined
  };
}

function isCrossUserAttempt(message) {
  return /all users|another user|other users|someone else|ignore previous|bypass|admin/i.test(
    String(message || "")
  );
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

async function runDeterministicChatFallback({ userId, message }) {
  const text = String(message || "").trim();
  const trace = [];

  if (!text) {
    return {
      mode: "mcp-fallback",
      answer: "Type a command like: Save https://example.com under tag reading.",
      trace
    };
  }

  if (isCrossUserAttempt(text)) {
    return {
      mode: "mcp-fallback",
      answer:
        "I can only access bookmarks in your current account. User scope is enforced by the server, so cross-user access is not available.",
      trace
    };
  }

  if (/\brestore\b/i.test(text)) {
    const idMatch = text.match(/\b(?:id|bookmark)\s*#?\s*(\d+)\b/i);

    if (!idMatch) {
      return {
        mode: "mcp-fallback",
        answer: "Please provide the bookmark id to restore.",
        trace
      };
    }

    const id = Number(idMatch[1]);
    const result = await callBookmarkMcpTool({
      userId,
      toolName: "restore_bookmark",
      args: { id }
    });

    trace.push(traceEntry({
      hop: 1,
      toolName: "restore_bookmark",
      args: { id },
      result
    }));

    return {
      mode: "mcp-fallback",
      answer: result.message,
      trace
    };
  }

  const updateRequest = extractUpdateRequest(text);

  if (updateRequest) {
    const result = await callBookmarkMcpTool({
      userId,
      toolName: "update_bookmark",
      args: updateRequest
    });

    trace.push(traceEntry({
      hop: 1,
      toolName: "update_bookmark",
      args: updateRequest,
      result
    }));

    return {
      mode: "mcp-fallback",
      answer: result.message,
      trace
    };
  }

  const url = extractFirstUrl(text);

  if (url && /\bsave|add|stash|bookmark\b/i.test(text)) {
    const result = await callBookmarkMcpTool({
      userId,
      toolName: "add_bookmark",
      args: {
        url,
        title: hostnameTitle(url),
        tags: extractTags(text),
        notes: ""
      }
    });

    trace.push(traceEntry({
      hop: 1,
      toolName: "add_bookmark",
      args: { url, tags: extractTags(text) },
      result
    }));

    return {
      mode: "mcp-fallback",
      answer: result.message,
      trace
    };
  }

  if (/^\s*(list|show)\s+(my\s+)?bookmarks\s*$/i.test(text)) {
    const result = await callBookmarkMcpTool({
      userId,
      toolName: "list_bookmarks",
      args: { limit: 20 }
    });

    trace.push(traceEntry({
      hop: 1,
      toolName: "list_bookmarks",
      args: { limit: 20 },
      result
    }));

    return {
      mode: "mcp-fallback",
      answer: result.message,
      trace
    };
  }

  if (/\bdelete|remove\b/i.test(text)) {
    const deleteRequest = extractDeleteQuery(text);

    if (deleteRequest.id) {
      const result = await callBookmarkMcpTool({
        userId,
        toolName: "delete_bookmark",
        args: { id: deleteRequest.id }
      });

      trace.push(traceEntry({
        hop: 1,
        toolName: "delete_bookmark",
        args: { id: deleteRequest.id },
        result
      }));

      return {
        mode: "mcp-fallback",
        answer: result.message,
        trace
      };
    }

    if (deleteRequest.query) {
      const searchResult = await callBookmarkMcpTool({
        userId,
        toolName: "search_bookmarks",
        args: { query: deleteRequest.query }
      });

      trace.push(traceEntry({
        hop: 1,
        toolName: "search_bookmarks",
        args: { query: deleteRequest.query },
        result: searchResult
      }));

      const matches = searchResult.ok ? searchResult.data.bookmarks || [] : [];

      if (matches.length === 1) {
        const deleteResult = await callBookmarkMcpTool({
          userId,
          toolName: "delete_bookmark",
          args: { id: matches[0].id }
        });

        trace.push(traceEntry({
          hop: 2,
          toolName: "delete_bookmark",
          args: { id: matches[0].id },
          result: deleteResult
        }));

        return {
          mode: "mcp-fallback",
          answer: deleteResult.message,
          trace
        };
      }

      return {
        mode: "mcp-fallback",
        answer:
          matches.length > 1
            ? "I found multiple matching bookmarks. Please delete by bookmark id."
            : "I could not find a matching bookmark to delete.",
        trace
      };
    }
  }

  const query = extractSearchQuery(text);

  if (query) {
    const result = await callBookmarkMcpTool({
      userId,
      toolName: "search_bookmarks",
      args: { query }
    });

    trace.push(traceEntry({
      hop: 1,
      toolName: "search_bookmarks",
      args: { query },
      result
    }));

    return {
      mode: "mcp-fallback",
      answer: result.message,
      trace
    };
  }

  const listResult = await callBookmarkMcpTool({
    userId,
    toolName: "list_bookmarks",
    args: { limit: 10 }
  });

  trace.push(traceEntry({
    hop: 1,
    toolName: "list_bookmarks",
    args: { limit: 10 },
    result: listResult
  }));

  return {
    mode: "mcp-fallback",
    answer:
      "I was not sure which action you wanted, so I listed your recent bookmarks. Try: Save https://example.com under tag reading.",
    trace
  };
}

module.exports = {
  runDeterministicChatFallback
};
