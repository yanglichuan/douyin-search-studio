import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { LruCache } from "../src/cache/lruCache.js";

describe("LruCache", () => {
  it("stores and retrieves entries before TTL expires", () => {
    let currentTime = 1000;
    const cache = new LruCache({ maxEntries: 3, defaultTtlMs: 500, nowFn: () => currentTime });

    cache.set("k1", { value: 42 });
    assert.deepEqual(cache.get("k1"), { value: 42 });

    currentTime += 500;
    assert.equal(cache.get("k1"), undefined);
    assert.equal(cache.getStats().hits, 1);
    assert.equal(cache.getStats().misses, 1);
  });

  it("evicts the least recently used entry when capacity is reached", () => {
    const cache = new LruCache({ maxEntries: 2, defaultTtlMs: 5000 });
    cache.set("a", 1);
    cache.set("b", 2);
    // Access "a" so "b" becomes least recently used.
    assert.equal(cache.get("a"), 1);
    cache.set("c", 3);

    assert.equal(cache.get("b"), undefined);
    assert.equal(cache.get("a"), 1);
    assert.equal(cache.get("c"), 3);
    assert.equal(cache.getStats().evictions, 1);
  });

  it("validates constructor bounds", () => {
    assert.throws(() => new LruCache({ maxEntries: 0 }), RangeError);
    assert.throws(() => new LruCache({ defaultTtlMs: -1 }), RangeError);
  });
});
