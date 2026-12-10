import type { z } from "zod";

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface LLMRequest {
  instructions: string;
  input: string;
  maxOutputTokens: number;
  signal?: AbortSignal;
  /** Called for every billed request, including ones whose output is rejected. */
  onUsage: (usage: TokenUsage) => void;
}

export interface LLMProvider {
  readonly model: string;
  generateStructured<T>(request: LLMRequest & { schema: z.ZodType<T>; schemaName: string }): Promise<T>;
  streamText(
    request: LLMRequest & { onDelta: (delta: string) => void; onReset: () => void },
  ): Promise<{ text: string; truncated: boolean }>;
}
