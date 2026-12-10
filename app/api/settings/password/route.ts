import { authedRoute, readJson } from "@/lib/api/handler";
import { changePasswordSchema } from "@/lib/api/schemas";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { getDb } from "@/lib/db/client";
import { AppError } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/security/rate-limit";

export const POST = authedRoute(async ({ request, userId }) => {
  enforceRateLimit(`password:${userId}`, 5, 15 * 60_000);
  const { currentPassword, newPassword } = await readJson(request, changePasswordSchema);
  const user = await getDb().user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true } });
  if (!(await verifyPassword(currentPassword, user.passwordHash))) {
    throw new AppError("The current password is incorrect.", 400, "bad_request");
  }
  // Bumping the version signs out every existing session, including this one.
  await getDb().user.update({
    where: { id: userId },
    data: { passwordHash: await hashPassword(newPassword), sessionVersion: { increment: 1 } },
  });
  return Response.json({ ok: true });
});
