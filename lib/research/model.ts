// Shapes the agent keeps in its graph state.
import type { TaskStatus } from "@/types/research";

export interface AgentTask {
  key: string;
  query: string;
  purpose: string;
  aspectId: string | null;
  iteration: number;
  status: TaskStatus;
  resultCount: number;
  error: string | null;
}

export interface SourceCandidate {
  url: string;
  urlHash: string;
  domain: string;
  title: string;
  publishedAt: string | null;
  excerpt: string;
  content: string;
  relevanceScore: number;
  qualityScore: number;
  qualitySignals: string[];
}

export interface AgentSource extends SourceCandidate {
  ref: number;
  retrievedAt: string;
  /** True once findings have been extracted from it. */
  processed: boolean;
}

export interface AgentFinding {
  key: string;
  aspectId: string | null;
  claim: string;
  evidence: { sourceRef: number; quote: string }[];
}
