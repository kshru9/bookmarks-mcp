const dotenv = require("dotenv");

const envFile = process.env.ENV_FILE || ".env";

dotenv.config({
  path: envFile
});
