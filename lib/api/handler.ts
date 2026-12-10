import { z } from "zod";
import { currentUser } from "../auth/session";
import { AppError } from "../errors";
import { assertSameOrigin } from "../security/origin";

const MAX_BODY_BYTES = 64 * 1024;

export async function readJson<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  if (!request.headers.get("content-type")?.includes("application/json")) {
    throw new AppError("Send a JSON body.", 415, "unsupported_media_type");
  }
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) throw new AppError("Request body is too large.", 413, "too_large");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new AppError("The request body is not valid JSON.");
  }
  return schema.parse(data);
}

export function errorResponse(error: unknown): Response {
  if (error instanceof AppError) {
    return Response.json({ error: { code: error.code, message: error.message } }, { status: error.status });
  }
  if (error instanceof z.ZodError) {
    const message = error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ");
    return Response.json({ error: { code: "invalid_request", message } }, { status: 400 });
  }
  console.error("[api]", error);
  return Response.json({ error: { code: "internal", message: "Something went wrong on the server." } }, { status: 500 });
}

type RouteContext = { params: Promise<Record<string, string>> };

/** A route handler for signed-in users, with origin checks and safe errors. */
export function authedRoute(
  handler: (args: { request: Request; userId: string; params: Record<string, string> }) => Promise<Response>,
) {
  return async (request: Request, context: RouteContext): Promise<Response> => {
    try {
      assertSameOrigin(request);
      const user = await currentUser();
      if (!user) throw new AppError("Sign in to continue.", 401, "unauthorized");
      return await handler({ request, userId: user.id, params: (await context.params) ?? {} });
    } catch (error) {
      return errorResponse(error);
    }
  };
}
