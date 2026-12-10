import { AppError } from "../errors";

/** Rejects state-changing requests sent by other sites. */
export function assertSameOrigin(request: Request): void {
  if (request.method === "GET" || request.method === "HEAD") return;
  const origin = request.headers.get("origin");
  if (!origin) return; // Non-browser clients; browsers always send Origin cross-site.
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const allowed = [host, process.env.AUTH_URL ? new URL(process.env.AUTH_URL).host : null];
  if (!URL.canParse(origin) || !allowed.includes(new URL(origin).host)) {
    throw new AppError("Cross-origin request rejected.", 403, "forbidden");
  }
}
