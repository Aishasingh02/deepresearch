import type { CitationValidation, Coverage, ResearchPlan, ResearchStage, UsageCounters } from "@/types/research";
import type { AgentFinding, AgentSource, AgentTask, SourceCandidate } from "./model";

/**
 * Everything the agent persists. All writes are idempotent so a node can be
 * re-run safely after a failure.
 */
export interface ResearchStore {
  setStage(stage: ResearchStage): Promise<void>;
  savePlan(plan: ResearchPlan): Promise<void>;
  saveTasks(tasks: AgentTask[]): Promise<void>;
  /** Returns the stored source. An already known URL keeps its original ref. */
  addSource(candidate: SourceCandidate): Promise<{ source: AgentSource; isNew: boolean }>;
  updateSourceContent(ref: number, content: string): Promise<void>;
  saveFindings(findings: AgentFinding[]): Promise<void>;
  saveCoverage(coverage: Coverage, iteration: number, stopReason: string | null): Promise<void>;
  saveReport(markdown: string, validation: CitationValidation, citedRefs: number[]): Promise<void>;
  saveUsage(usage: UsageCounters): Promise<void>;
  appendEvent(type: string, payload: Record<string, unknown>): Promise<void>;
}
