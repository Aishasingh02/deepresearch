import { AppError } from "../errors";

// In-memory sliding window. Sufficient for a single instance; replace with a
// shared store (for example Redis) before running several instances.
const globalStore = globalThis as unknown as { __rateLimits?: Map<string, number[]> };
const hits = (globalStore.__rateLimits ??= new Map<string, number[]>());

export function consumeRateLimit(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 10_000) {
    for (const [k, v] of hits) if (v.every((t) => now - t > 3_600_000)) hits.delete(k);
  }
  return true;
}

export function enforceRateLimit(key: string, limit: number, windowMs: number): void {
  if (!consumeRateLimit(key, limit, windowMs)) {
    throw new AppError("Too many requests. Please wait a while and try again.", 429, "rate_limited");
  }
}

/** Best effort. Only trustworthy when a reverse proxy sets the header. */
export function clientIp(headers: Headers): string {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || "local";
}
