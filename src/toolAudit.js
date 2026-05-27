const { query } = require("./db");

async function logToolEvent({ userId, toolName, argumentsJson = {}, resultStatus }) {
  try {
    await query(
      `
        INSERT INTO tool_events (user_id, tool_name, arguments_json, result_status)
        VALUES ($1, $2, $3, $4)
      `,
      [userId || null, toolName, JSON.stringify(argumentsJson || {}), resultStatus]
    );
  } catch (error) {
    console.error("Failed to log tool event:", error.message);
  }
}

module.exports = {
  logToolEvent
};
