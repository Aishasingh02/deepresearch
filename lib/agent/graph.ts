import { END, START, StateGraph, type BaseCheckpointSaver } from "@langchain/langgraph";
import type { AgentContext } from "./context";
import { evaluateNode } from "./nodes/evaluate";
import { extractNode } from "./nodes/extract";
import { planNode, understandNode } from "./nodes/plan";
import { publishNode, synthesizeNode, validateNode } from "./nodes/report";
import { searchNode } from "./nodes/search";
import { ResearchState } from "./state";

// Node names must differ from state keys.
export function buildResearchGraph(ctx: AgentContext, checkpointer: BaseCheckpointSaver) {
  return new StateGraph(ResearchState)
    .addNode("understand_query", understandNode(ctx))
    .addNode("generate_plan", planNode(ctx))
    .addNode("execute_searches", searchNode(ctx))
    .addNode("extract_findings", extractNode(ctx))
    .addNode("evaluate_coverage", evaluateNode(ctx))
    .addNode("synthesize_report", synthesizeNode(ctx))
    .addNode("validate_citations", validateNode(ctx))
    .addNode("publish_report", publishNode(ctx))
    .addEdge(START, "understand_query")
    .addEdge("understand_query", "generate_plan")
    .addEdge("generate_plan", "execute_searches")
    .addEdge("execute_searches", "extract_findings")
    .addEdge("extract_findings", "evaluate_coverage")
    .addConditionalEdges(
      "evaluate_coverage",
      (state) => (state.stopReason ? "synthesize_report" : "execute_searches"),
      ["synthesize_report", "execute_searches"],
    )
    .addEdge("synthesize_report", "validate_citations")
    .addEdge("validate_citations", "publish_report")
    .addEdge("publish_report", END)
    .compile({ checkpointer });
}

/**
 * Runs the workflow, continuing from the last checkpoint when one exists.
 */
export async function runResearchGraph(
  ctx: AgentContext,
  checkpointer: BaseCheckpointSaver,
  threadId: string,
  input: { query: string; instructions: string },
  onStart: (resumed: boolean) => Promise<void> = async () => {},
) {
  const graph = buildResearchGraph(ctx, checkpointer);
  const config = { configurable: { thread_id: threadId }, recursionLimit: 60, signal: ctx.signal };
  const snapshot = await graph.getState(config);
  const resumed = snapshot.next.length > 0;
  await onStart(resumed);
  // The report may already be written if the process died just before recording completion.
  const finished = !resumed && Boolean((snapshot.values as { report?: string }).report);
  const state = finished
    ? (snapshot.values as typeof ResearchState.State)
    : await graph.invoke(resumed ? null : input, config);
  return { state, resumed };
}
