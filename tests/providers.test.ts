// Exercises the real adapters over HTTP against stand-in servers.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { GeminiProvider } from "@/lib/llm/gemini";
import { CachedSearchProvider } from "@/lib/search/cache";
import { TavilyProvider } from "@/lib/search/tavily";
import type { SearchResult } from "@/lib/search/types";
import { startStubApis, type StubApis } from "./helpers/stub-apis.mjs";

let stub: StubApis;
beforeAll(async () => {
  stub = await startStubApis();
});
afterAll(() => stub.close());

const tavily = () => new TavilyProvider({ apiKey: "test-key", baseURL: stub.url, timeoutMs: 5000, retryBaseDelayMs: 5 });
const gemini = () =>
  new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-3.1-flash-lite",
    baseURL: `${stub.url}/v1beta`,
    timeoutMs: 5000,
    retryBaseDelayMs: 5,
  });

const options = { maxResults: 3, depth: "basic" as const };

describe("Tavily adapter", () => {
  it("sends the documented request and maps results", async () => {
    const { results } = await tavily().search("model licensing", options);
    expect(results[0]).toMatchObject({ url: expect.stringContaining("https://"), content: expect.any(String) });
    expect(stub.last("/search")).toMatchObject({
      authorization: "Bearer test-key",
      body: { query: "model licensing", search_depth: "basic", max_results: 3, include_raw_content: "markdown" },
    });
  });

  it("retries after rate limiting", async () => {
    stub.failNext("/search", 429, 2);
    await expect(tavily().search("retry me", options)).resolves.toMatchObject({ cached: false });
  });

  it("does not retry an invalid key, and reports it safely", async () => {
    stub.failNext("/search", 401, 1);
    const before = stub.count("/search");
    await expect(tavily().search("bad key", options)).rejects.toThrow("Check TAVILY_API_KEY");
    expect(stub.count("/search") - before).toBe(1);
  });

  it("aborts when cancelled", async () => {
    await expect(tavily().search("x", { ...options, signal: AbortSignal.abort("cancelled") })).rejects.toBe("cancelled");
  });

  it("fetches full page text", async () => {
    const pages = await tavily().extract(["https://a.example.com/x"], {});
    expect(pages).toEqual([{ url: "https://a.example.com/x", content: expect.stringContaining("Stub model") }]);
    expect(stub.last("/extract").body).toMatchObject({ urls: ["https://a.example.com/x"], extract_depth: "basic" });
  });

  it("serves repeated searches from the cache", async () => {
    const memory = new Map<string, SearchResult[]>();
    const cached = new CachedSearchProvider(
      tavily(),
      { get: async (k) => memory.get(k) ?? null, set: async (k, v) => void memory.set(k, v) },
      60_000,
    );
    const before = stub.count("/search");
    await cached.search("cache me", options);
    expect((await cached.search("  Cache ME ", options)).cached).toBe(true);
    expect(stub.count("/search") - before).toBe(1);
  });
});

describe("Gemini adapter", () => {
  const schema = z.object({ results: z.array(z.object({ id: z.number(), verdict: z.string(), reason: z.string() })) });
  const request = { instructions: "i", input: "q", maxOutputTokens: 100 };
  const structured = () => gemini().generateStructured({ ...request, schema, schemaName: "claim_verification", onUsage: () => {} });

  it("requests structured output with minimal thinking, validates it and reports usage", async () => {
    const usage: unknown[] = [];
    const data = await gemini().generateStructured({
      ...request,
      schema,
      schemaName: "claim_verification",
      onUsage: (u) => usage.push(u),
    });
    expect(data).toEqual({ results: [] });
    expect(usage).toEqual([{ inputTokens: 200, outputTokens: 100 }]);
    expect(stub.last("/gemini")).toMatchObject({
      url: "/v1beta/models/gemini-3.1-flash-lite:generateContent",
      apiKey: "test-key",
      body: {
        systemInstruction: { parts: [{ text: "i" }] },
        contents: [{ role: "user", parts: [{ text: "q" }] }],
        generationConfig: {
          maxOutputTokens: 100,
          thinkingConfig: { thinkingLevel: "MINIMAL" },
          responseMimeType: "application/json",
          responseJsonSchema: { type: "object", required: ["results"] },
        },
      },
    });
  });

  it("streams text deltas and counts usage once", async () => {
    const deltas: string[] = [];
    const usage: unknown[] = [];
    const result = await gemini().streamText({
      ...request,
      onUsage: (u) => usage.push(u),
      onDelta: (d) => deltas.push(d),
      onReset: () => {},
    });
    expect(deltas.length).toBeGreaterThan(1);
    expect(result).toEqual({ text: deltas.join(""), truncated: false });
    expect(usage).toHaveLength(1);
  });

  it("retries server errors", async () => {
    stub.failNext("/gemini", 500, 1);
    await expect(structured()).resolves.toEqual({ results: [] });
  });

  it("does not retry a rejected key", async () => {
    stub.failNext("/gemini", 403, 1);
    const before = stub.count("/gemini");
    await expect(structured()).rejects.toThrow("Check GEMINI_API_KEY");
    expect(stub.count("/gemini") - before).toBe(1);
  });

  it("asks again only once when the output does not fit", async () => {
    const before = stub.count("/gemini");
    await expect(
      gemini().generateStructured({ ...request, schema: z.object({ results: z.string() }), schemaName: "x", onUsage: () => {} }),
    ).rejects.toThrow("malformed output");
    expect(stub.count("/gemini") - before).toBe(2);
  });
});
