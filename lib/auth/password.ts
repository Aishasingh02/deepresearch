import bcrypt from "bcryptjs";
import { z } from "zod";

export const passwordSchema = z
  .string()
  .min(10, "Use at least 10 characters.")
  // bcrypt ignores everything past 72 bytes.
  .refine((v) => Buffer.byteLength(v, "utf8") <= 72, "Use at most 72 characters.");

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address."));

export const hashPassword = (password: string) => bcrypt.hash(password, 12);

// Compared against when no account exists, so response time does not reveal accounts.
const DUMMY_HASH = "$2b$12$u4mVdwFphq7aZ2cPkzKE5.dqcDm3oJFbbdsKJtMTlXUJQ5LOEKEYy";

export async function verifyPassword(password: string, hash: string | null | undefined): Promise<boolean> {
  const matches = await bcrypt.compare(password, hash ?? DUMMY_HASH);
  return Boolean(hash) && matches;
}
