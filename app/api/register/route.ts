import { errorResponse, readJson } from "@/lib/api/handler";
import { registerSchema } from "@/lib/api/schemas";
import { hashPassword } from "@/lib/auth/password";
import { getDb } from "@/lib/db/client";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { assertSameOrigin } from "@/lib/security/origin";
import { clientIp, enforceRateLimit } from "@/lib/security/rate-limit";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    if (!getEnv().ALLOW_REGISTRATION) throw new AppError("Registration is closed.", 403, "forbidden");
    enforceRateLimit(`register:${clientIp(request.headers)}`, 10, 3_600_000);
    const { name, email, password } = await readJson(request, registerSchema);

    const db = getDb();
    const passwordHash = await hashPassword(password);
    const created = await db.user.createMany({
      data: [{ email, name: name || null, passwordHash }],
      skipDuplicates: true,
    });
    if (created.count === 0) throw new AppError("An account with this email already exists.", 409, "conflict");
    return Response.json({ ok: true }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
