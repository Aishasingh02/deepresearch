import { authedRoute } from "@/lib/api/handler";
import { idParam } from "@/lib/api/schemas";
import { getSessionDetail } from "@/lib/research/service";

export const GET = authedRoute(async ({ userId, params }) => {
  const session = await getSessionDetail(userId, idParam.parse(params.id));
  return Response.json({ sources: session.sources });
});
