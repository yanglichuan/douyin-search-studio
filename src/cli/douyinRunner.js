import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { CLI_TIMEOUT_MS, DEFAULT_CLI_BIN } from "../config.js";

const execFileAsync = promisify(execFile);

/**
 * Structured error raised when douyin-open-cli fails or returns an API error.
 */
export class CliExecutionError extends Error {
  /**
   * @param {string} message
   * @param {{ code?: string, statusCode?: number, details?: unknown }} options
   */
  constructor(message, { code = "CLI_ERROR", statusCode = 502, details = null } = {}) {
    super(message);
    this.name = "CliExecutionError";
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

/**
 * Build CLI arguments for a validated search query.
 * @param {ReturnType<import('./normalizer.js').parseSearchQuery>} query
 * @returns {string[]}
 */
export function buildSearchArgs(query) {
  const args = ["search", query.mode, "--keyword", query.keyword, "--count", String(query.count)];

  if (query.cursor > 0) {
    args.push("--cursor", String(query.cursor));
  }
  if (query.searchId) {
    args.push("--search-id", query.searchId);
  }
  if (query.mode !== "users" && query.sortType > 0) {
    args.push("--sort-type", String(query.sortType));
  }
  if ((query.mode === "all" || query.mode === "video") && query.publishTime > 0) {
    args.push("--publish-time", String(query.publishTime));
  }
  if (query.mode === "all" && query.duration) {
    args.push("--duration", query.duration);
  }
  if (query.mode === "users" && query.userFilter) {
    args.push("--filter", query.userFilter);
  }

  return args;
}

/**
 * Safe runner for douyin-open-cli with in-flight request deduplication.
 */
export class DouyinCliRunner {
  /**
   * @param {{ cliBin?: string, timeoutMs?: number, execFn?: typeof execFileAsync }} options
   */
  constructor({ cliBin = DEFAULT_CLI_BIN, timeoutMs = CLI_TIMEOUT_MS, execFn = execFileAsync } = {}) {
    this.cliBin = cliBin;
    this.timeoutMs = timeoutMs;
    this.execFn = execFn;
    this.inFlightRequests = new Map();
  }

  /**
   * Execute a CLI command and return parsed JSON output.
   * Deduplicates identical concurrent invocations.
   * @param {string[]} args
   * @returns {Promise<Record<string, any>>}
   */
  async runJson(args) {
    const dedupeKey = JSON.stringify(args);
    const existingPromise = this.inFlightRequests.get(dedupeKey);
    if (existingPromise) {
      return existingPromise;
    }

    const requestPromise = this.executeOnce(args).finally(() => {
      this.inFlightRequests.delete(dedupeKey);
    });
    this.inFlightRequests.set(dedupeKey, requestPromise);
    return requestPromise;
  }

  async executeOnce(args) {
    try {
      const { stdout } = await this.execFn(this.cliBin, args, {
        timeout: this.timeoutMs,
        maxBuffer: 8 * 1024 * 1024,
        env: { ...process.env, METRICS_LOG_LEVEL: "none" }
      });
      return parseCliJson(stdout);
    } catch (error) {
      throw mapExecutionError(error);
    }
  }

  async getAuthStatus() {
    return this.runJson(["auth", "status"]);
  }

  async search(query) {
    return this.runJson(buildSearchArgs(query));
  }

  async getVideoText(videoId) {
    if (!/^\d+$/.test(videoId)) {
      throw new CliExecutionError("videoId must be a positive numeric string", {
        code: "INVALID_VIDEO_ID",
        statusCode: 400
      });
    }
    return this.runJson(["video", "text", "--video-id", videoId]);
  }
}

function parseCliJson(rawOutput) {
  const trimmed = String(rawOutput || "").trim();
  if (!trimmed) {
    throw new CliExecutionError("douyin-open-cli returned empty output", { code: "EMPTY_OUTPUT" });
  }
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (parseErr) {
    throw new CliExecutionError(`Invalid JSON from douyin-open-cli: ${parseErr.message}`, {
      code: "INVALID_JSON"
    });
  }
  if (parsed.ok === false) {
    const errorCode = parsed.error?.code || "CLI_API_ERROR";
    const statusCode = errorCode === "AUTH_REQUIRED" ? 401 : errorCode === "REQUEST_TIMEOUT" ? 504 : 502;
    throw new CliExecutionError(parsed.error?.message || "Douyin API returned an error", {
      code: errorCode,
      statusCode,
      details: parsed.error?.details || null
    });
  }
  return parsed;
}

function mapExecutionError(error) {
  if (error instanceof CliExecutionError) return error;
  if (error?.stdout) {
    try {
      return parseCliJson(error.stdout);
    } catch (mappedErr) {
      if (mappedErr instanceof CliExecutionError) return mappedErr;
    }
  }
  if (error?.code === "ENOENT") {
    return new CliExecutionError("douyin-open-cli binary not found. Please install it first.", {
      code: "CLI_NOT_FOUND",
      statusCode: 500
    });
  }
  if (error?.killed || error?.signal === "SIGTERM") {
    return new CliExecutionError("douyin-open-cli request timed out", {
      code: "REQUEST_TIMEOUT",
      statusCode: 504
    });
  }
  return new CliExecutionError(error?.message || "Failed to execute douyin-open-cli", {
    code: "CLI_EXEC_FAILED",
    statusCode: 502
  });
}
