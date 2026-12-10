export interface StubApis {
  url: string;
  close(): Promise<void>;
  failNext(path: string, status: number, times: number): void;
  last(path: string): { url: string; authorization: string; apiKey: string; body: Record<string, unknown> };
  count(path: string): number;
  setDelay(ms: number): void;
}

export function startStubApis(options?: { port?: number; delayMs?: number }): Promise<StubApis>;
