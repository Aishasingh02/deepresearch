import { getDb } from "../db/client";
import { getEnv } from "../env";
import { AppError } from "../errors";
import { CachedSearchProvider, type CacheStore } from "./cache";
import { TavilyProvider } from "./tavily";
import type { SearchProvider, SearchResult } from "./types";

export type { SearchProvider, SearchResult } from "./types";

const databaseCache: CacheStore = {
  async get(key) {
    const row = await getDb().searchCache.findUnique({ where: { key } });
    return row && row.expiresAt > new Date() ? (row.response as unknown as SearchResult[]) : null;
  },
  async set(key, value, ttlMs) {
    // PostgreSQL JSON cannot hold NUL characters.
    const response = JSON.parse(JSON.stringify(value).replace(/\\u0000/g, ""));
    const expiresAt = new Date(Date.now() + ttlMs);
    await getDb().searchCache.upsert({ where: { key }, create: { key, response, expiresAt }, update: { response, expiresAt } });
    if (Math.random() < 0.05) await getDb().searchCache.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  },
};

/** The one place to change when adding another search provider. */
export function createSearchProvider(): SearchProvider {
  const env = getEnv();
  if (!env.TAVILY_API_KEY) throw new AppError("TAVILY_API_KEY is not configured on the server.", 503, "not_configured");
  const tavily = new TavilyProvider({ apiKey: env.TAVILY_API_KEY, baseURL: env.TAVILY_BASE_URL, timeoutMs: env.SEARCH_TIMEOUT_MS });
  return new CachedSearchProvider(tavily, databaseCache, env.SEARCH_CACHE_TTL_MINUTES * 60_000);
}
