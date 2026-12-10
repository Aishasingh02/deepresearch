import { z } from "zod";
import { ProviderError } from "../errors";
import { parseRetryAfter, withRetry } from "../retry";
import type { ExtractedPage, SearchOptions, SearchProvider, SearchResult } from "./types";

const searchResponse = z.object({
  results: z.array(
    z.object({
      url: z.string(),
      title: z.string().nullish(),
      content: z.string().nullish(),
      raw_content: z.string().nullish(),
      score: z.number().nullish(),
      published_date: z.string().nullish(),
    }),
  ),
});

const extractResponse = z.object({
  results: z.array(z.object({ url: z.string(), raw_content: z.string().nullish() })),
});

const MAX_RESPONSE_CONTENT = 200_000;

export interface TavilyOptions {
  apiKey: string;
  baseURL: string;
  timeoutMs: number;
  retryBaseDelayMs?: number;
}

export class TavilyProvider implements SearchProvider {
  readonly name = "tavily";

  constructor(private readonly options: TavilyOptions) {}

  async search(query: string, { maxResults, depth, signal }: SearchOptions) {
    const body = await this.post(
      "/search",
      {
        query,
        search_depth: depth,
        max_results: Math.min(maxResults, 20),
        include_raw_content: "markdown",
        include_published_date: true,
      },
      searchResponse,
      signal,
    );
    const results: SearchResult[] = body.results.map((r) => ({
      url: r.url,
      title: r.title?.trim() || r.url,
      snippet: r.content ?? "",
      content: r.raw_content?.slice(0, MAX_RESPONSE_CONTENT) ?? null,
      score: Math.min(1, Math.max(0, r.score ?? 0)),
      publishedAt: r.published_date ?? null,
    }));
    return { results, cached: false };
  }

  async extract(urls: string[], { signal }: { signal?: AbortSignal }): Promise<ExtractedPage[]> {
    if (urls.length === 0) return [];
    const body = await this.post(
      "/extract",
      { urls: urls.slice(0, 20), extract_depth: "basic", format: "markdown" },
      extractResponse,
      signal,
    );
    return body.results
      .filter((r) => r.raw_content)
      .map((r) => ({ url: r.url, content: r.raw_content!.slice(0, MAX_RESPONSE_CONTENT) }));
  }

  private post<T>(path: string, payload: unknown, schema: z.ZodType<T>, signal?: AbortSignal): Promise<T> {
    return withRetry(
      async () => {
        const timeout = AbortSignal.timeout(this.options.timeoutMs);
        let response: Response;
        let json: unknown;
        try {
          response = await fetch(`${this.options.baseURL.replace(/\/$/, "")}${path}`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.options.apiKey}` },
            body: JSON.stringify(payload),
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
          });
          json = response.ok ? await response.json() : null;
        } catch (error) {
          signal?.throwIfAborted();
          const timedOut = timeout.aborted;
          throw new ProviderError(timedOut ? "The search request timed out." : "Could not reach the search service.", {
            provider: "search",
            retryable: true,
            cause: error,
          });
        }
        if (!response.ok) throw this.httpError(response);
        const parsed = schema.safeParse(json);
        if (!parsed.success) {
          throw new ProviderError("The search service returned an unexpected response.", {
            provider: "search",
            retryable: false,
            cause: parsed.error,
          });
        }
        return parsed.data;
      },
      { signal, baseDelayMs: this.options.retryBaseDelayMs ?? 1000, retries: 2 },
    );
  }

  private httpError(response: Response): ProviderError {
    const { status } = response;
    const message =
      status === 401
        ? "The search service rejected the API key. Check TAVILY_API_KEY."
        : status === 432 || status === 433
          ? "The search plan usage limit has been reached."
          : status === 429
            ? "The search service is rate limiting requests."
            : `The search request failed (HTTP ${status}).`;
    return new ProviderError(message, {
      provider: "search",
      retryable: status === 429 || status >= 500,
      retryAfterMs: parseRetryAfter(response.headers.get("retry-after")),
    });
  }
}
