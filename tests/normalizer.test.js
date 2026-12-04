import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  extractHashtags,
  normalizeSearchResponse,
  parseSearchQuery,
  ValidationError
} from "../src/cli/normalizer.js";
import { buildSearchArgs } from "../src/cli/douyinRunner.js";

describe("parseSearchQuery", () => {
  it("parses valid query parameters with defaults", () => {
    const parsed = parseSearchQuery({ keyword: " 勾股定理 " });
    assert.equal(parsed.mode, "all");
    assert.equal(parsed.keyword, "勾股定理");
    assert.equal(parsed.count, 10);
    assert.equal(parsed.sortType, 0);
    assert.equal(parsed.publishTime, 0);
    assert.equal(parsed.duration, "");
  });

  it("rejects empty keyword and invalid enum filters", () => {
    assert.throws(() => parseSearchQuery({ keyword: "   " }), ValidationError);
    assert.throws(() => parseSearchQuery({ keyword: "数学", mode: "unknown" }), ValidationError);
    assert.throws(() => parseSearchQuery({ keyword: "数学", sortType: "9" }), ValidationError);
    assert.throws(() => parseSearchQuery({ keyword: "数学", publishTime: "30" }), ValidationError);
    assert.throws(() => parseSearchQuery({ keyword: "数学", duration: "bad" }), ValidationError);
  });
});

describe("buildSearchArgs", () => {
  it("builds CLI flags scoped to the selected search mode", () => {
    const allQuery = parseSearchQuery({
      mode: "all",
      keyword: "勾股定理",
      count: "5",
      sortType: "1",
      publishTime: "7",
      duration: "1~5",
      cursor: "12",
      searchId: "sid-1"
    });
    assert.deepEqual(buildSearchArgs(allQuery), [
      "search", "all",
      "--keyword", "勾股定理",
      "--count", "5",
      "--cursor", "12",
      "--search-id", "sid-1",
      "--sort-type", "1",
      "--publish-time", "7",
      "--duration", "1~5"
    ]);

    const userQuery = parseSearchQuery({ mode: "users", keyword: "老师", sortType: "1", duration: "0" });
    assert.deepEqual(buildSearchArgs(userQuery), [
      "search", "users",
      "--keyword", "老师",
      "--count", "10"
    ]);
  });
});

describe("normalizeSearchResponse", () => {
  it("normalizes search all payload into unified video cards", () => {
    const normalized = normalizeSearchResponse({
      ok: true,
      data: {
        log_id: "log-123",
        data: {
          cursor: 6,
          has_more: true,
          search_id: "sid-123",
          result: [{
            type: 1,
            aweme_info: {
              aweme_id: "7713608388978421098",
              desc: "一分钟掌握勾股定理 #数学 #初中",
              create_time: 1795964406,
              video: {
                cover: { url_list: ["https://example.com/c.jpg"] },
                play_addr: "https://www.iesdouyin.com/share/video/7713608388978421098/"
              },
              author: { nickname: "数学龚老师", avatar_thumb: { url_list: ["https://example.com/a.jpg"] } },
              statistics: { digg_count: 1200 }
            }
          }]
        }
      }
    }, "all");

    assert.equal(normalized.hasMore, true);
    assert.equal(normalized.items.length, 1);
    assert.equal(normalized.items[0].embedUrl, "https://open.douyin.com/player/video?vid=7713608388978421098&autoplay=1");
    assert.deepEqual(normalized.items[0].hashtags, ["数学", "初中"]);
    assert.equal(normalized.items[0].stats.diggCount, 1200);
  });

  it("deduplicates extracted hashtags", () => {
    assert.deepEqual(extractHashtags("测试 #数学 #物理 #数学"), ["数学", "物理"]);
  });
});
