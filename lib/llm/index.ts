import { getEnv } from "../env";
import { AppError } from "../errors";
import { GeminiProvider } from "./gemini";
import type { LLMProvider } from "./types";

export type { LLMProvider, TokenUsage } from "./types";

/** The one place to change when adding another LLM provider. */
export function createLLMProvider(): LLMProvider {
  const env = getEnv();
  if (!env.GEMINI_API_KEY) throw new AppError("GEMINI_API_KEY is not configured on the server.", 503, "not_configured");
  return new GeminiProvider({
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL,
    baseURL: env.GEMINI_BASE_URL,
    timeoutMs: env.LLM_TIMEOUT_MS,
  });
}
