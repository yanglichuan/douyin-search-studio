import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CACHE_MAX_ENTRIES, CACHE_TTL_MS, DEFAULT_HOST, DEFAULT_PORT } from "../config.js";
import { LruCache } from "../cache/lruCache.js";
import { DouyinCliRunner } from "../cli/douyinRunner.js";
import { createRequestHandler } from "./router.js";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const staticDir = path.resolve(currentDir, "../public");

const cache = new LruCache({
  maxEntries: CACHE_MAX_ENTRIES,
  defaultTtlMs: CACHE_TTL_MS
});
const runner = new DouyinCliRunner();
const handler = createRequestHandler({ runner, cache, staticDir });
const server = http.createServer(handler);

server.listen(DEFAULT_PORT, DEFAULT_HOST, () => {
  console.log(`Douyin Search Studio running at http://${DEFAULT_HOST}:${DEFAULT_PORT}`);
});

function shutdown(signal) {
  console.log(`\nReceived ${signal}, shutting down gracefully...`);
  server.close(() => process.exit(0));
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
