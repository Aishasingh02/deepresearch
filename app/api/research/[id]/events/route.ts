import { authedRoute } from "@/lib/api/handler";
import { idParam } from "@/lib/api/schemas";
import { getDb } from "@/lib/db/client";
import { AppError } from "@/lib/errors";
import { researchEventStream } from "@/lib/streaming/sse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authedRoute(async ({ request, userId, params }) => {
  const sessionId = idParam.parse(params.id);
  const exists = await getDb().researchSession.count({ where: { id: sessionId, userId } });
  if (!exists) throw new AppError("Research session not found.", 404, "not_found");

  const cursor = Number(request.headers.get("last-event-id") ?? new URL(request.url).searchParams.get("after") ?? 0);
  const after = Number.isSafeInteger(cursor) && cursor > 0 ? cursor : 0;

  return new Response(researchEventStream({ sessionId, userId, after, signal: request.signal }), {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
});
