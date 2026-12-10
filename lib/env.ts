import { z } from "zod";

const optionalString = z.preprocess((v) => (v === "" ? undefined : v), z.string().optional());
const optionalNumber = z.preprocess(
  (v) => (v === "" || v === undefined ? undefined : v),
  z.coerce.number().nonnegative().optional(),
);
const numberWithDefault = (fallback: number, min = 0) =>
  z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(min).default(fallback));

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  GEMINI_API_KEY: optionalString,
  GEMINI_MODEL: z.preprocess((v) => (v === "" ? undefined : v), z.string().default("gemini-3.1-flash-lite")),
  GEMINI_BASE_URL: z.preprocess((v) => (v === "" ? undefined : v), z.string().default("https://generativelanguage.googleapis.com/v1beta")),
  LLM_TIMEOUT_MS: numberWithDefault(180_000, 1000),
  LLM_INPUT_COST_PER_MTOK: optionalNumber,
  LLM_OUTPUT_COST_PER_MTOK: optionalNumber,
  TAVILY_API_KEY: optionalString,
  TAVILY_BASE_URL: z.preprocess((v) => (v === "" ? undefined : v), z.string().default("https://api.tavily.com")),
  SEARCH_TIMEOUT_MS: numberWithDefault(45_000, 1000),
  SEARCH_CACHE_TTL_MINUTES: numberWithDefault(1440),
  MAX_CONCURRENT_RESEARCH: numberWithDefault(1, 1),
  MAX_CONCURRENT_PER_USER: numberWithDefault(1, 1),
  RESEARCH_RUNS_PER_HOUR: numberWithDefault(10, 1),
  ALLOW_REGISTRATION: z.preprocess((v) => v !== "false", z.boolean()),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

export function getEnv(): Env {
  if (!cached) {
    const parsed = envSchema.safeParse(process.env);
    if (!parsed.success) {
      const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      throw new Error(`Invalid environment configuration: ${problems}`);
    }
    cached = parsed.data;
  }
  return cached;
}

/** Names of provider keys that are missing. Research cannot start without them. */
export function missingProviderKeys(): string[] {
  const env = getEnv();
  return (["GEMINI_API_KEY", "TAVILY_API_KEY"] as const).filter((name) => !env[name]);
}
