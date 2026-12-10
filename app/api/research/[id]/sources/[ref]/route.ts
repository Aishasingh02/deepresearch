import { z } from "zod";
import { authedRoute } from "@/lib/api/handler";
import { idParam } from "@/lib/api/schemas";
import { getSource } from "@/lib/research/service";

export const GET = authedRoute(async ({ userId, params }) => {
  const ref = z.coerce.number().int().positive().parse(params.ref);
  return Response.json({ source: await getSource(userId, idParam.parse(params.id), ref) });
});
