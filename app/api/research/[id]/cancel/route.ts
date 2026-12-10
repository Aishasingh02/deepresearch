import { authedRoute } from "@/lib/api/handler";
import { idParam } from "@/lib/api/schemas";
import { cancelSession } from "@/lib/research/service";

export const POST = authedRoute(async ({ userId, params }) => {
  await cancelSession(userId, idParam.parse(params.id));
  return Response.json({ ok: true }, { status: 202 });
});
