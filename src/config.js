import os from "node:os";
import path from "node:path";

export const DEFAULT_PORT = Number(process.env.PORT || 3900);
export const DEFAULT_HOST = process.env.HOST || "127.0.0.1";
export const CLI_TIMEOUT_MS = Number(process.env.CLI_TIMEOUT_MS || 22000);
export const CACHE_MAX_ENTRIES = Number(process.env.CACHE_MAX_ENTRIES || 120);
export const CACHE_TTL_MS = Number(process.env.CACHE_TTL_MS || 5 * 60 * 1000);

export const DEFAULT_CLI_BIN =
  process.env.DOUYIN_OPEN_CLI_BIN ||
  path.join(os.homedir(), ".local", "bin", "douyin-open-cli");

export const ALLOWED_SEARCH_MODES = Object.freeze(["all", "video", "image-text", "users"]);
export const ALLOWED_SORT_TYPES = Object.freeze([0, 1, 2]);
export const ALLOWED_PUBLISH_TIMES = Object.freeze([0, 1, 7, 180]);
export const ALLOWED_DURATIONS = Object.freeze(["", "0", "1~5", "5~10000"]);

export const MIN_PAGE_COUNT = 1;
export const MAX_PAGE_COUNT = 30;
export const DEFAULT_PAGE_COUNT = 10;
export const MAX_KEYWORD_LENGTH = 100;
