import { authedRoute } from "@/lib/api/handler";
import { idParam } from "@/lib/api/schemas";
import { startSession } from "@/lib/research/service";

export const POST = authedRoute(async ({ userId, params }) => {
  await startSession(userId, idParam.parse(params.id), "resume");
  return Response.json({ ok: true }, { status: 202 });
});
