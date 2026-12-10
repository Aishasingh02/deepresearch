/** An error whose message is safe to show to the end user. */
export class AppError extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly code = "bad_request",
  ) {
    super(message);
    this.name = "AppError";
  }
}

/** A failure from an external provider. `message` is safe to show; details stay in `cause`. */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly options: { provider: "llm" | "search"; retryable: boolean; retryAfterMs?: number; cause?: unknown },
  ) {
    super(message, { cause: options.cause });
    this.name = "ProviderError";
  }
}

/** Message that can be stored and shown without leaking internals. */
export function publicErrorMessage(error: unknown): string {
  if (error instanceof AppError || error instanceof ProviderError) return error.message;
  return "An unexpected error occurred. Check the server logs for details.";
}
