/**
 * Bounded LRU cache with per-entry TTL expiration and hit/miss metrics.
 */
export class LruCache {
  /**
   * @param {{ maxEntries?: number, defaultTtlMs?: number, nowFn?: () => number }} options
   */
  constructor({ maxEntries = 100, defaultTtlMs = 300000, nowFn = Date.now } = {}) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1) {
      throw new RangeError("maxEntries must be a positive integer");
    }
    if (!Number.isFinite(defaultTtlMs) || defaultTtlMs < 1) {
      throw new RangeError("defaultTtlMs must be a positive number");
    }
    this.maxEntries = maxEntries;
    this.defaultTtlMs = defaultTtlMs;
    this.nowFn = nowFn;
    this.entries = new Map();
    this.hitCount = 0;
    this.missCount = 0;
    this.evictionCount = 0;
  }

  /**
   * Retrieve a cached value if present and not expired.
   * @param {string} cacheKey
   * @returns {unknown | undefined}
   */
  get(cacheKey) {
    const record = this.entries.get(cacheKey);
    if (!record) {
      this.missCount += 1;
      return undefined;
    }
    if (record.expiresAt <= this.nowFn()) {
      this.entries.delete(cacheKey);
      this.missCount += 1;
      return undefined;
    }
    // Refresh recency by reinserting at the Map tail.
    this.entries.delete(cacheKey);
    this.entries.set(cacheKey, record);
    this.hitCount += 1;
    return record.value;
  }

  /**
   * Store a value in the cache with optional custom TTL.
   * @param {string} cacheKey
   * @param {unknown} value
   * @param {number} [ttlMs]
   */
  set(cacheKey, value, ttlMs = this.defaultTtlMs) {
    if (this.entries.has(cacheKey)) {
      this.entries.delete(cacheKey);
    } else if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
        this.evictionCount += 1;
      }
    }
    this.entries.set(cacheKey, {
      value,
      expiresAt: this.nowFn() + ttlMs
    });
  }

  /**
   * Clear all entries and return the number of removed items.
   * @returns {number}
   */
  clear() {
    const removedCount = this.entries.size;
    this.entries.clear();
    return removedCount;
  }

  /**
   * Return current cache utilization and hit/miss statistics.
   */
  getStats() {
    const totalLookups = this.hitCount + this.missCount;
    const hitRate = totalLookups > 0 ? Number((this.hitCount / totalLookups).toFixed(3)) : 0;
    return {
      size: this.entries.size,
      maxEntries: this.maxEntries,
      hits: this.hitCount,
      misses: this.missCount,
      evictions: this.evictionCount,
      hitRate
    };
  }
}
