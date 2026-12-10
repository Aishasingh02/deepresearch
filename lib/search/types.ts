export interface SearchResult {
  url: string;
  title: string;
  /** Short snippet chosen by the provider. */
  snippet: string;
  /** Full page text when the provider returned it. */
  content: string | null;
  score: number;
  publishedAt: string | null;
}

export interface SearchOptions {
  maxResults: number;
  depth: "basic" | "advanced";
  signal?: AbortSignal;
}

export interface ExtractedPage {
  url: string;
  content: string;
}

export interface SearchProvider {
  readonly name: string;
  search(query: string, options: SearchOptions): Promise<{ results: SearchResult[]; cached: boolean }>;
  /** Retrieves page text. Pages that fail are simply absent from the result. */
  extract(urls: string[], options: { signal?: AbortSignal }): Promise<ExtractedPage[]>;
}
