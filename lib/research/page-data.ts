import { notFound } from "next/navigation";
import { requireUser } from "../auth/session";
import { AppError } from "../errors";
import { getSessionDetail } from "./service";

/** Loads a session for a page, for its owner only. */
export async function loadSessionPage(id: string, path: string) {
  const user = await requireUser(path);
  try {
    return await getSessionDetail(user.id, id);
  } catch (error) {
    if (error instanceof AppError && error.status === 404) notFound();
    throw error;
  }
}
