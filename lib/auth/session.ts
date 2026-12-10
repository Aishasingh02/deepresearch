import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "../db/client";
import { auth } from "./config";

/** The signed-in user, or null. Rejects tokens issued before a password change. */
export const currentUser = cache(async () => {
  const session = await auth();
  if (!session?.user?.id) return null;
  const user = await getDb().user.findUnique({
    where: { id: session.user.id },
    select: { id: true, email: true, name: true, sessionVersion: true, defaultMode: true, defaultInstructions: true },
  });
  return user && user.sessionVersion === session.user.sessionVersion ? user : null;
});

export async function requireUser(returnTo = "/") {
  const user = await currentUser();
  if (!user) redirect(`/login?callbackUrl=${encodeURIComponent(returnTo)}`);
  return user;
}
