import { authedRoute, readJson } from "@/lib/api/handler";
import { createResearchSchema } from "@/lib/api/schemas";
import { createSession, listSessions, startSession } from "@/lib/research/service";
import { enforceRateLimit } from "@/lib/security/rate-limit";

export const GET = authedRoute(async ({ request, userId }) => {
  const search = new URL(request.url).searchParams.get("q")?.slice(0, 200) ?? undefined;
  return Response.json({ sessions: await listSessions(userId, { search }) });
});

export const POST = authedRoute(async ({ request, userId }) => {
  const input = await readJson(request, createResearchSchema);
  enforceRateLimit(`create:${userId}`, 60, 3_600_000);
  const { id } = await createSession(userId, input);
  let startError: string | null = null;
  if (input.start) {
    // The session is kept even if it cannot start, so the query is not lost.
    try {
      await startSession(userId, id, "start");
    } catch (error) {
      if (!(error instanceof Error) || error.name !== "AppError") throw error;
      startError = error.message;
    }
  }
  return Response.json({ id, startError }, { status: 201 });
});
