class TTLCache {
  constructor() {
    this.store = new Map();
    this.inFlight = new Map();
    this.maxEntries = 500;
  }

  getEntry(key) {
    return this.store.get(key) || null;
  }

  set(key, value, ttlMs) {
    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) this.store.delete(oldestKey);
    }
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
      storedAt: Date.now(),
    });
  }

  /**
   * Returns { value, cached, stale, error } and deduplicates concurrent fetches.
   */
  async getOrFetch(key, ttlMs, fetcher, { force = false } = {}) {
    const now = Date.now();
    const existing = this.store.get(key);

    if (!force && existing && existing.expiresAt > now) {
      return { value: existing.value, cached: true, stale: false, error: null };
    }

    if (this.inFlight.has(key)) {
      try {
        const value = await this.inFlight.get(key);
        return { value, cached: false, stale: false, error: null };
      } catch (err) {
        if (existing) {
          return { value: existing.value, cached: true, stale: true, error: err };
        }
        throw err;
      }
    }

    const promise = (async () => {
      const value = await fetcher();
      this.set(key, value, ttlMs);
      return value;
    })();

    this.inFlight.set(key, promise);

    try {
      const value = await promise;
      return { value, cached: false, stale: false, error: null };
    } catch (err) {
      if (existing) {
        return { value: existing.value, cached: true, stale: true, error: err };
      }
      throw err;
    } finally {
      this.inFlight.delete(key);
    }
  }

  stats() {
    const now = Date.now();
    let fresh = 0;
    for (const entry of this.store.values()) {
      if (entry.expiresAt > now) fresh += 1;
    }
    return { totalKeys: this.store.size, freshKeys: fresh, inFlight: this.inFlight.size };
  }
}

export const cache = new TTLCache();
