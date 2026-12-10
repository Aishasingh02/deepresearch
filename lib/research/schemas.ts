// Structured outputs requested from the model. Strict mode requires every field,
// so these use no optional fields; sizes are clamped in code.
import { z } from "zod";

export const understandingSchema = z.object({
  title: z.string(),
  objective: z.string(),
  aspects: z.array(z.object({ name: z.string(), description: z.string() })),
  informationNeeds: z.array(z.string()),
  timeSensitive: z.boolean(),
});

const queryItem = z.object({
  query: z.string(),
  purpose: z.string(),
  aspectId: z.string(),
});

export const planSchema = z.object({
  sourceStrategy: z.string(),
  queries: z.array(queryItem),
});

export const extractionSchema = z.object({
  findings: z.array(
    z.object({
      aspectId: z.string(),
      claim: z.string(),
      evidence: z.array(z.object({ sourceRef: z.number(), quote: z.string() })),
    }),
  ),
});

export const coverageSchema = z.object({
  aspects: z.array(
    z.object({ aspectId: z.string(), status: z.enum(["covered", "partial", "missing"]), note: z.string() }),
  ),
  gaps: z.array(z.string()),
  contradictions: z.array(z.object({ topic: z.string(), description: z.string(), sourceRefs: z.array(z.number()) })),
  sufficient: z.boolean(),
  followUpQueries: z.array(queryItem),
});

export const verificationSchema = z.object({
  results: z.array(
    z.object({ id: z.number(), verdict: z.enum(["supported", "partial", "unsupported"]), reason: z.string() }),
  ),
});
