import { createHash } from "node:crypto";
import type { SearchOptions, SearchProvider, SearchResult } from "./types";

export interface CacheStore {
  get(key: string): Promise<SearchResult[] | null>;
  set(key: string, value: SearchResult[], ttlMs: number): Promise<void>;
}

/** Reuses identical searches for a while. Cache failures never fail research. */
export class CachedSearchProvider implements SearchProvider {
  readonly name: string;

  constructor(
    private readonly inner: SearchProvider,
    private readonly store: CacheStore,
    private readonly ttlMs: number,
  ) {
    this.name = inner.name;
  }

  async search(query: string, options: SearchOptions) {
    if (this.ttlMs <= 0) return this.inner.search(query, options);
    const key = createHash("sha256")
      .update(JSON.stringify([this.name, query.trim().toLowerCase(), options.depth, options.maxResults]))
      .digest("hex");
    const hit = await this.store.get(key).catch(() => null);
    if (hit) return { results: hit, cached: true };
    const fresh = await this.inner.search(query, options);
    if (fresh.results.length > 0) await this.store.set(key, fresh.results, this.ttlMs).catch(() => {});
    return fresh;
  }

  extract(urls: string[], options: { signal?: AbortSignal }) {
    return this.inner.extract(urls, options);
  }
}
