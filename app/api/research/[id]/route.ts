import { authedRoute, readJson } from "@/lib/api/handler";
import { idParam, renameSchema } from "@/lib/api/schemas";
import { deleteSession, getSessionDetail, renameSession } from "@/lib/research/service";

export const GET = authedRoute(async ({ userId, params }) =>
  Response.json({ session: await getSessionDetail(userId, idParam.parse(params.id)) }),
);

export const PATCH = authedRoute(async ({ request, userId, params }) => {
  const { title } = await readJson(request, renameSchema);
  await renameSession(userId, idParam.parse(params.id), title);
  return Response.json({ ok: true });
});

export const DELETE = authedRoute(async ({ userId, params }) => {
  await deleteSession(userId, idParam.parse(params.id));
  return Response.json({ ok: true });
});
