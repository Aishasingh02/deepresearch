import { z } from "zod";
import { emailSchema, passwordSchema } from "../auth/password";

export const modeSchema = z.enum(["QUICK", "STANDARD", "DEEP"]);

export const createResearchSchema = z.object({
  query: z.string().trim().min(8, "Describe what you want researched.").max(2000),
  instructions: z.string().trim().max(2000).default(""),
  mode: modeSchema,
  depth: z.number().int().min(1).max(5).nullish(),
  /** Start immediately after creating. */
  start: z.boolean().default(true),
});

export const renameSchema = z.object({ title: z.string().trim().min(1).max(120) });

export const registerSchema = z.object({
  name: z.string().trim().max(80).default(""),
  email: emailSchema,
  password: passwordSchema,
});

export const preferencesSchema = z.object({
  name: z.string().trim().max(80),
  defaultMode: modeSchema,
  defaultInstructions: z.string().trim().max(2000),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: passwordSchema,
});

export const idParam = z.string().regex(/^[a-z0-9]{10,40}$/i, "Invalid id");
