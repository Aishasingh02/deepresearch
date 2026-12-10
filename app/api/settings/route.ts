import { authedRoute, readJson } from "@/lib/api/handler";
import { preferencesSchema } from "@/lib/api/schemas";
import { getDb } from "@/lib/db/client";

export const PATCH = authedRoute(async ({ request, userId }) => {
  const { name, ...preferences } = await readJson(request, preferencesSchema);
  await getDb().user.update({ where: { id: userId }, data: { ...preferences, name: name || null } });
  return Response.json({ ok: true });
});
