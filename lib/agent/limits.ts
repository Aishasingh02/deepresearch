import type { ResearchLimits, ResearchMode } from "@/types/research";

export const MODE_LIMITS: Record<ResearchMode, ResearchLimits> = {
  QUICK: {
    maxIterations: 1,
    maxToolCalls: 5,
    queriesPerIteration: 3,
    resultsPerQuery: 5,
    maxSources: 12,
    maxPageExtractions: 5,
    maxTokens: 150_000,
    maxDurationMs: 5 * 60_000,
    searchDepth: "basic",
    verifyClaims: false,
    reportWords: [500, 900],
  },
  STANDARD: {
    maxIterations: 3,
    maxToolCalls: 16,
    queriesPerIteration: 5,
    resultsPerQuery: 6,
    maxSources: 30,
    maxPageExtractions: 10,
    maxTokens: 500_000,
    maxDurationMs: 12 * 60_000,
    searchDepth: "basic",
    verifyClaims: true,
    reportWords: [1200, 2000],
  },
  DEEP: {
    maxIterations: 5,
    maxToolCalls: 36,
    queriesPerIteration: 6,
    resultsPerQuery: 8,
    maxSources: 60,
    maxPageExtractions: 25,
    maxTokens: 1_500_000,
    maxDurationMs: 25 * 60_000,
    searchDepth: "advanced",
    verifyClaims: true,
    reportWords: [2000, 3500],
  },
};

/** An explicit depth (1 to 5) overrides the number of rounds and scales budgets with it. */
export function resolveLimits(mode: ResearchMode, depth?: number | null): ResearchLimits {
  const base = MODE_LIMITS[mode];
  if (!depth) return { ...base };
  const rounds = Math.min(5, Math.max(1, Math.round(depth)));
  const scale = Math.min(2.5, Math.max(0.5, rounds / base.maxIterations));
  return {
    ...base,
    maxIterations: rounds,
    maxToolCalls: Math.max(base.queriesPerIteration + 2, Math.round(base.maxToolCalls * scale)),
    maxSources: Math.max(base.resultsPerQuery * 2, Math.round(base.maxSources * scale)),
    maxTokens: Math.round(base.maxTokens * Math.max(1, scale)),
    maxDurationMs: Math.round(base.maxDurationMs * Math.max(1, scale)),
  };
}
