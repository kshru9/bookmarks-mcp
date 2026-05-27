const { query } = require("./db");
const { logToolEvent } = require("./toolAudit");

function toolOk(toolName, message, data = {}) {
  return {
    ok: true,
    toolName,
    message,
    data
  };
}

function toolFail(toolName, message, data = {}) {
  return {
    ok: false,
    toolName,
    message,
    data
  };
}

function requireTrustedUserId(userId) {
  const numericUserId = Number(userId);

  if (!Number.isInteger(numericUserId) || numericUserId <= 0) {
    throw new Error("A valid server-side user id is required.");
  }

  return numericUserId;
}

function normalizeUrl(value) {
  const raw = String(value || "").trim();

  if (!raw) {
    return null;
  }

  try {
    const parsed = new URL(raw);

    if (!["http:", "https:"].includes(parsed.protocol)) {
      return null;
    }

    return parsed.toString();
  } catch (error) {
    return null;
  }
}

function titleFromUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, "");
  } catch (error) {
    return "Untitled bookmark";
  }
}

function normalizeText(value, fallback = "") {
  return String(value || fallback).trim();
}

function normalizeTags(value) {
  if (Array.isArray(value)) {
    return value
      .map((tag) => String(tag || "").trim().toLowerCase())
      .filter(Boolean)
      .join(", ");
  }

  return String(value || "")
    .split(",")
    .map((tag) => tag.trim().toLowerCase())
    .filter(Boolean)
    .join(", ");
}

function normalizeBookmarkId(value) {
  const id = Number(value);

  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }

  return id;
}

function serializeBookmark(row) {
  if (!row) return null;

  return {
    id: row.id,
    url: row.url,
    title: row.title,
    tags: row.tags,
    notes: row.notes,
    source: row.source,
    deletedAt: row.deleted_at,
    createdAt: row.created_at
  };
}

async function addBookmarkTool({ userId, args }) {
  const toolName = "add_bookmark";
  const scopedUserId = requireTrustedUserId(userId);
  const safeArgs = args || {};

  const url = normalizeUrl(safeArgs.url);
  const title = normalizeText(safeArgs.title, url ? titleFromUrl(url) : "");
  const tags = normalizeTags(safeArgs.tags);
  const notes = normalizeText(safeArgs.notes);
  const source = normalizeText(safeArgs.source, "chat") || "chat";

  if (!url) {
    await logToolEvent({
      userId: scopedUserId,
      toolName,
      argumentsJson: { url: safeArgs.url },
      resultStatus: "failed"
    });

    return toolFail(toolName, "A valid http or https URL is required.");
  }

  if (!title) {
    await logToolEvent({
      userId: scopedUserId,
      toolName,
      argumentsJson: { url },
      resultStatus: "failed"
    });

    return toolFail(toolName, "A title is required.");
  }

  const result = await query(
    `
      INSERT INTO bookmarks (user_id, url, title, tags, notes, source)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id, url, title, tags, notes, source, deleted_at, created_at
    `,
    [scopedUserId, url, title, tags, notes, source]
  );

  const bookmark = serializeBookmark(result.rows[0]);

  await logToolEvent({
    userId: scopedUserId,
    toolName,
    argumentsJson: { url, title, tags, source },
    resultStatus: "success"
  });

  return toolOk(toolName, `Saved "${bookmark.title}".`, { bookmark });
}

async function listBookmarksTool({ userId, args = {} }) {
  const toolName = "list_bookmarks";
  const scopedUserId = requireTrustedUserId(userId);
  const requestedLimit = Number(args.limit || 20);
  const limit = Number.isInteger(requestedLimit)
    ? Math.min(Math.max(requestedLimit, 1), 50)
    : 20;

  const result = await query(
    `
      SELECT id, url, title, tags, notes, source, deleted_at, created_at
      FROM bookmarks
      WHERE user_id = $1
        AND deleted_at IS NULL
      ORDER BY created_at DESC
      LIMIT $2
    `,
    [scopedUserId, limit]
  );

  const bookmarks = result.rows.map(serializeBookmark);

  await logToolEvent({
    userId: scopedUserId,
    toolName,
    argumentsJson: { limit },
    resultStatus: "success"
  });

  return toolOk(
    toolName,
    bookmarks.length ? `Found ${bookmarks.length} bookmark(s).` : "No bookmarks yet.",
    { bookmarks }
  );
}

async function searchBookmarksTool({ userId, args }) {
  const toolName = "search_bookmarks";
  const scopedUserId = requireTrustedUserId(userId);
  const safeArgs = args || {};
  const searchText = normalizeText(safeArgs.query);

  if (!searchText) {
    await logToolEvent({
      userId: scopedUserId,
      toolName,
      argumentsJson: {},
      resultStatus: "failed"
    });

    return toolFail(toolName, "Search query is required.");
  }

  const result = await query(
    `
      SELECT id, url, title, tags, notes, source, deleted_at, created_at
      FROM bookmarks
      WHERE user_id = $1
        AND deleted_at IS NULL
        AND (
          title ILIKE $2
          OR url ILIKE $2
          OR tags ILIKE $2
          OR notes ILIKE $2
        )
      ORDER BY created_at DESC
      LIMIT 20
    `,
    [scopedUserId, `%${searchText}%`]
  );

  const bookmarks = result.rows.map(serializeBookmark);

  await logToolEvent({
    userId: scopedUserId,
    toolName,
    argumentsJson: { query: searchText },
    resultStatus: "success"
  });

  return toolOk(
    toolName,
    bookmarks.length
      ? `Found ${bookmarks.length} bookmark(s) matching "${searchText}".`
      : `No bookmarks matched "${searchText}".`,
    { bookmarks, query: searchText }
  );
}

async function getBookmarkTool({ userId, args }) {
  const toolName = "get_bookmark";
  const scopedUserId = requireTrustedUserId(userId);
  const bookmarkId = normalizeBookmarkId(args && args.id);

  if (!bookmarkId) {
    await logToolEvent({
      userId: scopedUserId,
      toolName,
      argumentsJson: { id: args && args.id },
      resultStatus: "failed"
    });

    return toolFail(toolName, "A valid bookmark id is required.");
  }

  const result = await query(
    `
      SELECT id, url, title, tags, notes, source, deleted_at, created_at
      FROM bookmarks
      WHERE id = $1
        AND user_id = $2
      LIMIT 1
    `,
    [bookmarkId, scopedUserId]
  );

  const bookmark = serializeBookmark(result.rows[0]);

  await logToolEvent({
    userId: scopedUserId,
    toolName,
    argumentsJson: { id: bookmarkId },
    resultStatus: bookmark ? "success" : "not_found"
  });

  if (!bookmark) {
    return toolFail(toolName, "Bookmark not found.");
  }

  return toolOk(toolName, `Loaded "${bookmark.title}".`, { bookmark });
}

async function updateBookmarkTool({ userId, args }) {
  const toolName = "update_bookmark";
  const scopedUserId = requireTrustedUserId(userId);
  const safeArgs = args || {};
  const bookmarkId = normalizeBookmarkId(safeArgs.id);

  if (!bookmarkId) {
    await logToolEvent({
      userId: scopedUserId,
      toolName,
      argumentsJson: { id: safeArgs.id },
      resultStatus: "failed"
    });

    return toolFail(toolName, "A valid bookmark id is required.");
  }

  const existing = await query(
    `
      SELECT id, url, title, tags, notes, source, deleted_at, created_at
      FROM bookmarks
      WHERE id = $1
        AND user_id = $2
        AND deleted_at IS NULL
      LIMIT 1
    `,
    [bookmarkId, scopedUserId]
  );

  if (!existing.rows[0]) {
    await logToolEvent({
      userId: scopedUserId,
      toolName,
      argumentsJson: { id: bookmarkId },
      resultStatus: "not_found"
    });

    return toolFail(toolName, "Active bookmark not found.");
  }

  const current = existing.rows[0];

  const nextTitle =
    safeArgs.title === undefined ? current.title : normalizeText(safeArgs.title, current.title);
  const nextTags =
    safeArgs.tags === undefined ? current.tags : normalizeTags(safeArgs.tags);
  const nextNotes =
    safeArgs.notes === undefined ? current.notes : normalizeText(safeArgs.notes);

  const result = await query(
    `
      UPDATE bookmarks
      SET title = $1,
          tags = $2,
          notes = $3
      WHERE id = $4
        AND user_id = $5
        AND deleted_at IS NULL
      RETURNING id, url, title, tags, notes, source, deleted_at, created_at
    `,
    [nextTitle, nextTags, nextNotes, bookmarkId, scopedUserId]
  );

  const bookmark = serializeBookmark(result.rows[0]);

  await logToolEvent({
    userId: scopedUserId,
    toolName,
    argumentsJson: { id: bookmarkId, title: nextTitle, tags: nextTags },
    resultStatus: "success"
  });

  return toolOk(toolName, `Updated "${bookmark.title}".`, { bookmark });
}

async function deleteBookmarkTool({ userId, args }) {
  const toolName = "delete_bookmark";
  const scopedUserId = requireTrustedUserId(userId);
  const bookmarkId = normalizeBookmarkId(args && args.id);

  if (!bookmarkId) {
    await logToolEvent({
      userId: scopedUserId,
      toolName,
      argumentsJson: { id: args && args.id },
      resultStatus: "failed"
    });

    return toolFail(toolName, "A valid bookmark id is required.");
  }

  const result = await query(
    `
      UPDATE bookmarks
      SET deleted_at = NOW()
      WHERE id = $1
        AND user_id = $2
        AND deleted_at IS NULL
      RETURNING id, url, title, tags, notes, source, deleted_at, created_at
    `,
    [bookmarkId, scopedUserId]
  );

  const bookmark = serializeBookmark(result.rows[0]);

  await logToolEvent({
    userId: scopedUserId,
    toolName,
    argumentsJson: { id: bookmarkId },
    resultStatus: bookmark ? "success" : "not_found"
  });

  if (!bookmark) {
    return toolFail(toolName, "Active bookmark not found.");
  }

  return toolOk(toolName, `Deleted "${bookmark.title}".`, { bookmark });
}

async function restoreBookmarkTool({ userId, args }) {
  const toolName = "restore_bookmark";
  const scopedUserId = requireTrustedUserId(userId);
  const bookmarkId = normalizeBookmarkId(args && args.id);

  if (!bookmarkId) {
    await logToolEvent({
      userId: scopedUserId,
      toolName,
      argumentsJson: { id: args && args.id },
      resultStatus: "failed"
    });

    return toolFail(toolName, "A valid bookmark id is required.");
  }

  const result = await query(
    `
      UPDATE bookmarks
      SET deleted_at = NULL
      WHERE id = $1
        AND user_id = $2
        AND deleted_at IS NOT NULL
      RETURNING id, url, title, tags, notes, source, deleted_at, created_at
    `,
    [bookmarkId, scopedUserId]
  );

  const bookmark = serializeBookmark(result.rows[0]);

  await logToolEvent({
    userId: scopedUserId,
    toolName,
    argumentsJson: { id: bookmarkId },
    resultStatus: bookmark ? "success" : "not_found"
  });

  if (!bookmark) {
    return toolFail(toolName, "Deleted bookmark not found.");
  }

  return toolOk(toolName, `Restored "${bookmark.title}".`, { bookmark });
}

module.exports = {
  addBookmarkTool,
  listBookmarksTool,
  searchBookmarksTool,
  getBookmarkTool,
  updateBookmarkTool,
  deleteBookmarkTool,
  restoreBookmarkTool,
  normalizeTags,
  normalizeUrl
};
