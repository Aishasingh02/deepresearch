import { Annotation } from "@langchain/langgraph";
import type { CitationValidation, Coverage, ResearchPlan, ResearchStage } from "@/types/research";
import type { AgentFinding, AgentSource, AgentTask } from "../research/model";

const replace = <T>(fallback: () => T) => Annotation<T>({ reducer: (_previous, next) => next, default: fallback });

export const ResearchState = Annotation.Root({
  query: replace<string>(() => ""),
  instructions: replace<string>(() => ""),
  plan: replace<ResearchPlan | null>(() => null),
  tasks: replace<AgentTask[]>(() => []),
  sources: replace<AgentSource[]>(() => []),
  findings: replace<AgentFinding[]>(() => []),
  coverage: replace<Coverage | null>(() => null),
  iteration: replace<number>(() => 0),
  stage: replace<ResearchStage | null>(() => null),
  /** Why research stopped gathering; null while it continues. */
  stopReason: replace<string | null>(() => null),
  draft: replace<string>(() => ""),
  draftTruncated: replace<boolean>(() => false),
  citedRefs: replace<number[]>(() => []),
  validation: replace<CitationValidation | null>(() => null),
  report: replace<string>(() => ""),
  /** Non-fatal problems encountered along the way. */
  warnings: Annotation<string[]>({ reducer: (previous, next) => [...previous, ...next], default: () => [] }),
});

export type ResearchStateType = typeof ResearchState.State;
export type ResearchStateUpdate = typeof ResearchState.Update;
