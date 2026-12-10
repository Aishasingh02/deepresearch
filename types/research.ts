// Shared between server and client. Keep this file free of runtime dependencies.

export type ResearchMode = "QUICK" | "STANDARD" | "DEEP";

export type SessionStatus =
  | "DRAFT"
  | "QUEUED"
  | "RUNNING"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED"
  | "INTERRUPTED";

export const ACTIVE_STATUSES: readonly SessionStatus[] = ["QUEUED", "RUNNING"];

export const RESUMABLE_STATUSES: readonly SessionStatus[] = ["FAILED", "CANCELLED", "INTERRUPTED"];

export type ResearchStage =
  | "UNDERSTAND"
  | "PLAN"
  | "SEARCH"
  | "EXTRACT"
  | "EVALUATE"
  | "SYNTHESIZE"
  | "VALIDATE"
  | "PUBLISH";

export type TaskStatus = "PENDING" | "RUNNING" | "COMPLETED" | "FAILED" | "SKIPPED";

export interface ResearchLimits {
  maxIterations: number;
  maxToolCalls: number;
  queriesPerIteration: number;
  resultsPerQuery: number;
  maxSources: number;
  maxPageExtractions: number;
  maxTokens: number;
  maxDurationMs: number;
  searchDepth: "basic" | "advanced";
  verifyClaims: boolean;
  reportWords: [number, number];
}

export interface UsageCounters {
  inputTokens: number;
  outputTokens: number;
  llmCalls: number;
  searchCalls: number;
  extractCalls: number;
  cacheHits: number;
  activeMs: number;
}

export interface Aspect {
  id: string;
  name: string;
  description: string;
}

export interface ResearchPlan {
  title: string;
  objective: string;
  aspects: Aspect[];
  informationNeeds: string[];
  sourceStrategy: string;
  timeSensitive: boolean;
}

export type AspectStatus = "covered" | "partial" | "missing";

export interface Contradiction {
  topic: string;
  description: string;
  sourceRefs: number[];
}

export interface Coverage {
  /** Percentage derived from per-aspect status, not a confidence value. */
  overall: number;
  sufficient: boolean;
  aspects: { aspectId: string; status: AspectStatus; note: string; domainCount: number }[];
  gaps: string[];
  contradictions: Contradiction[];
}

export interface CitationValidation {
  citedSources: number;
  citationCount: number;
  removedUnknownCitations: number;
  removedUrls: number;
  unverifiedQuotes: number;
  claimsChecked: number;
  warnings: { kind: "uncited-figure" | "figure-not-in-source" | "unsupported-claim" | "quote"; text: string; detail: string }[];
}

export interface TaskDTO {
  key: string;
  query: string;
  purpose: string;
  aspectId: string | null;
  iteration: number;
  status: TaskStatus;
  resultCount: number;
  error: string | null;
}

export interface SourceDTO {
  ref: number;
  url: string;
  domain: string;
  title: string;
  publishedAt: string | null;
  retrievedAt: string;
  excerpt: string;
  relevanceScore: number;
  qualityScore: number;
  qualitySignals: string[];
  citationNumber: number | null;
}

export interface FindingDTO {
  id: string;
  aspectId: string | null;
  claim: string;
  evidence: { sourceRef: number; quote: string }[];
}

export interface EventDTO {
  seq: number;
  type: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface SessionSummaryDTO {
  id: string;
  title: string;
  query: string;
  mode: ResearchMode;
  status: SessionStatus;
  createdAt: string;
  completedAt: string | null;
  sourceCount: number;
}

export interface SessionDetailDTO extends SessionSummaryDTO {
  instructions: string;
  depth: number | null;
  stage: ResearchStage | null;
  iteration: number;
  limits: ResearchLimits;
  plan: ResearchPlan | null;
  coverage: Coverage | null;
  stopReason: string | null;
  errorMessage: string | null;
  usage: UsageCounters;
  estimatedCostUsd: number | null;
  tasks: TaskDTO[];
  sources: SourceDTO[];
  findings: FindingDTO[];
  report: { markdown: string; validation: CitationValidation } | null;
}

export type DraftMessage =
  | { type: "snapshot"; text: string }
  | { type: "delta"; text: string }
  | { type: "reset" };
