import { z } from "zod";
import { ProviderError } from "../errors";
import { parseRetryAfter, withRetry } from "../retry";
import type { LLMProvider, LLMRequest, TokenUsage } from "./types";

export interface GeminiOptions {
  apiKey: string;
  model: string;
  baseURL: string;
  timeoutMs: number;
  retryBaseDelayMs?: number;
}

const responseShape = z.object({
  candidates: z
    .array(
      z.object({
        content: z
          .object({ parts: z.array(z.object({ text: z.string().optional(), thought: z.boolean().optional() })).optional() })
          .optional(),
        finishReason: z.string().optional(),
      }),
    )
    .optional(),
  promptFeedback: z.object({ blockReason: z.string().optional() }).optional(),
  usageMetadata: z
    .object({
      promptTokenCount: z.number().optional(),
      candidatesTokenCount: z.number().optional(),
      thoughtsTokenCount: z.number().optional(),
    })
    .optional(),
  error: z.object({ message: z.string().optional() }).optional(),
});

type GeminiResponse = z.infer<typeof responseShape>;

const textOf = (response: GeminiResponse) =>
  (response.candidates?.[0]?.content?.parts ?? [])
    .filter((p) => !p.thought)
    .map((p) => p.text ?? "")
    .join("");

/** Thinking tokens are billed as output. */
const usageOf = (response: GeminiResponse): TokenUsage => ({
  inputTokens: response.usageMetadata?.promptTokenCount ?? 0,
  outputTokens: (response.usageMetadata?.candidatesTokenCount ?? 0) + (response.usageMetadata?.thoughtsTokenCount ?? 0),
});

const failure = (message: string, retryable: boolean, cause?: unknown, retryAfterMs?: number) =>
  new ProviderError(message, { provider: "llm", retryable, retryAfterMs, cause });

function checkBlocked(response: GeminiResponse) {
  const reason = response.promptFeedback?.blockReason ?? response.candidates?.[0]?.finishReason;
  if (reason && reason !== "STOP" && reason !== "MAX_TOKENS") {
    throw failure(`The language model declined to answer (${reason}).`, false);
  }
}

async function httpError(response: Response): Promise<ProviderError> {
  const { status } = response;
  // Kept as the cause for the server log; never shown to users.
  const body = await response.text().catch(() => "");
  const badKey = status === 401 || status === 403 || body.includes("API_KEY_INVALID");
  const message = badKey
    ? "The language model rejected the API key. Check GEMINI_API_KEY."
    : status === 404
      ? "The configured model is not available. Check GEMINI_MODEL."
      : status === 429
        ? "The language model rate limit or quota was reached. Try again later."
        : `The language model request failed (HTTP ${status}).`;
  // Gemini states the wait in the body, as "retryDelay": "13s".
  const delay = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(body)?.[1];
  const retryAfterMs = delay ? Number(delay) * 1000 : parseRetryAfter(response.headers.get("retry-after"));
  return failure(message, !badKey && (status === 408 || status === 429 || status >= 500), body.slice(0, 1000), retryAfterMs);
}

export class GeminiProvider implements LLMProvider {
  readonly model: string;

  constructor(private readonly options: GeminiOptions) {
    this.model = options.model;
  }

  async generateStructured<T>(request: LLMRequest & { schema: z.ZodType<T>; schemaName: string }): Promise<T> {
    const jsonSchema: Record<string, unknown> = z.toJSONSchema(request.schema);
    delete jsonSchema.$schema;
    // Every malformed reply is paid for, so ask again only once.
    let malformed = 0;

    return withRetry(
      async () => {
        const response = await this.send("generateContent", request, {
          responseMimeType: "application/json",
          responseJsonSchema: jsonSchema,
        });
        const body = this.parse(await response.json().catch(() => null));
        request.onUsage(usageOf(body));
        checkBlocked(body);
        if (body.candidates?.[0]?.finishReason === "MAX_TOKENS") throw failure("The language model response was cut off.", false);
        try {
          return request.schema.parse(JSON.parse(textOf(body)));
        } catch (error) {
          throw failure("The language model returned malformed output.", ++malformed < 2, error);
        }
      },
      { signal: request.signal, baseDelayMs: this.options.retryBaseDelayMs ?? 1500 },
    );
  }

  async streamText(
    request: LLMRequest & { onDelta: (delta: string) => void; onReset: () => void },
  ): Promise<{ text: string; truncated: boolean }> {
    return withRetry(
      async () => {
        let text = "";
        let usage: TokenUsage | null = null;
        let finishReason: string | undefined;
        try {
          const response = await this.send("streamGenerateContent?alt=sse", request);
          const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
          let buffer = "";
          for (let part = await reader.read(); !part.done; part = await reader.read()) {
            buffer += part.value;
            const lines = buffer.split("\n");
            buffer = lines.pop()!;
            for (const line of lines) {
              if (!line.startsWith("data:")) continue;
              const chunk = this.parse(JSON.parse(line.slice(5)));
              if (chunk.error) throw failure("The language model failed while writing.", true, chunk.error.message);
              if (chunk.usageMetadata) usage = usageOf(chunk); // running totals
              checkBlocked(chunk);
              finishReason = chunk.candidates?.[0]?.finishReason ?? finishReason;
              const delta = textOf(chunk);
              if (delta) {
                text += delta;
                request.onDelta(delta);
              }
            }
          }
          if (!finishReason) throw failure("The language model stream ended early.", true);
          return { text, truncated: finishReason === "MAX_TOKENS" };
        } catch (error) {
          if (text) request.onReset();
          request.signal?.throwIfAborted();
          if (error instanceof ProviderError) throw error;
          throw failure("The connection to the language model was lost.", true, error);
        } finally {
          if (usage) request.onUsage(usage);
        }
      },
      { signal: request.signal, baseDelayMs: this.options.retryBaseDelayMs ?? 1500, retries: 2 },
    );
  }

  private parse(json: unknown): GeminiResponse {
    const parsed = responseShape.safeParse(json);
    if (!parsed.success) throw failure("The language model returned an unexpected response.", false, parsed.error);
    return parsed.data;
  }

  private async send(method: string, request: LLMRequest, generationConfig: Record<string, unknown> = {}): Promise<Response> {
    const timeout = AbortSignal.timeout(this.options.timeoutMs);
    // The cheapest thinking setting. Other model families use their defaults.
    const thinking = /^gemini-3.*flash-lite/.test(this.model) ? { thinkingConfig: { thinkingLevel: "MINIMAL" } } : {};
    let response: Response;
    try {
      response = await fetch(`${this.options.baseURL.replace(/\/$/, "")}/models/${this.model}:${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": this.options.apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: request.instructions }] },
          contents: [{ role: "user", parts: [{ text: request.input }] }],
          generationConfig: { maxOutputTokens: request.maxOutputTokens, ...thinking, ...generationConfig },
        }),
        signal: request.signal ? AbortSignal.any([request.signal, timeout]) : timeout,
      });
    } catch (error) {
      request.signal?.throwIfAborted();
      throw failure(
        timeout.aborted ? "The language model request timed out." : "Could not reach the language model service.",
        true,
        error,
      );
    }
    if (!response.ok) throw await httpError(response);
    return response;
  }
}
