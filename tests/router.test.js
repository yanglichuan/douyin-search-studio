import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LruCache } from "../src/cache/lruCache.js";
import { createRequestHandler } from "../src/server/router.js";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const staticDir = path.resolve(currentDir, "../src/public");

describe("HTTP API router", () => {
  let cliCallCount = 0;
  const mockRunner = {
    async getAuthStatus() {
      return { ok: true, data: { logged_in: true, credential_status: "valid", expires_at: "2026-12-05T00:00:00Z" } };
    },
    async search(query) {
      cliCallCount += 1;
      return {
        ok: true,
        data: {
          log_id: "mock-log",
          data: {
            cursor: 5,
            has_more: false,
            search_id: "mock-sid",
            result: [{
              type: 1,
              aweme_info: {
                aweme_id: "123456",
                desc: `Mock result for ${query.keyword} #demo`,
                author: { nickname: "Tester" },
                statistics: { digg_count: 99 }
              }
            }]
          }
        }
      };
    },
    async getVideoText(videoId) {
      return { ok: true, data: { log_id: "text-log", data: { high_quality_text: `Transcript for ${videoId}` } } };
    }
  };

  const cache = new LruCache({ maxEntries: 10, defaultTtlMs: 60000 });
  const server = http.createServer(createRequestHandler({ runner: mockRunner, cache, staticDir }));

  let baseUrl = "";
  const serverReady = new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      baseUrl = `http://127.0.0.1:${address.port}`;
      resolve();
    });
  });

  after(() => new Promise((resolve) => server.close(resolve)));

  it("serves /api/search with LRU cache hit on repeated requests", async () => {
    await serverReady;
    const first = await fetch(`${baseUrl}/api/search?mode=all&keyword=勾股定理`);
    assert.equal(first.status, 200);
    assert.equal(first.headers.get("x-cache"), "MISS");
    const firstBody = await first.json();
    assert.equal(firstBody.items.length, 1);

    const second = await fetch(`${baseUrl}/api/search?mode=all&keyword=勾股定理`);
    assert.equal(second.status, 200);
    assert.equal(second.headers.get("x-cache"), "HIT");
    assert.equal(cliCallCount, 1);
  });

  it("returns 400 on invalid search parameters", async () => {
    await serverReady;
    const response = await fetch(`${baseUrl}/api/search?mode=invalid&keyword=test`);
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.equal(body.ok, false);
    assert.equal(body.error.code, "VALIDATION_ERROR");
  });

  it("extracts video transcript via /api/video/text", async () => {
    await serverReady;
    const response = await fetch(`${baseUrl}/api/video/text?videoId=7713608388978421098`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.text, "Transcript for 7713608388978421098");
  });

  it("rejects non-allowlisted hosts on /api/image to prevent SSRF", async () => {
    await serverReady;
    const response = await fetch(`${baseUrl}/api/image?url=${encodeURIComponent("https://example.com/a.jpg")}`);
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.equal(body.ok, false);
    assert.equal(body.error.code, "VALIDATION_ERROR");
  });

  it("serves static index.html at root", async () => {
    await serverReady;
    const response = await fetch(`${baseUrl}/`);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /Douyin Search Studio/);
  });
});
