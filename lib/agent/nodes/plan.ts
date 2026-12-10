import type { ResearchPlan } from "@/types/research";
import type { AgentTask } from "../../research/model";
import { planPrompt, understandPrompt } from "../../research/prompts";
import { planSchema, understandingSchema } from "../../research/schemas";
import { sanitizeText } from "../../security/untrusted";
import { ask, enterStage, type AgentContext } from "../context";
import type { ResearchStateType, ResearchStateUpdate } from "../state";

export function understandNode(ctx: AgentContext) {
  return async (state: ResearchStateType): Promise<ResearchStateUpdate> => {
    await enterStage(ctx, "UNDERSTAND");
    const result = await ask(ctx, understandPrompt(state.query, state.instructions), understandingSchema, "understanding");

    const aspects = result.aspects.slice(0, 7).map((a, i) => ({
      id: `A${i + 1}`,
      name: sanitizeText(a.name, 120),
      description: sanitizeText(a.description, 400),
    }));
    if (aspects.length === 0) aspects.push({ id: "A1", name: "Main question", description: sanitizeText(state.query, 400) });

    const plan: ResearchPlan = {
      title: sanitizeText(result.title, 90) || sanitizeText(state.query, 90),
      objective: sanitizeText(result.objective, 800),
      aspects,
      informationNeeds: result.informationNeeds.slice(0, 10).map((n) => sanitizeText(n, 300)),
      sourceStrategy: "",
      timeSensitive: result.timeSensitive,
    };
    await ctx.store.savePlan(plan);
    return { plan, stage: "UNDERSTAND" };
  };
}

export const queryKey = (query: string) => query.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Cleans, deduplicates and caps proposed queries, and turns them into tasks. */
export function toTasks(
  proposed: { query: string; purpose: string; aspectId: string }[],
  existing: AgentTask[],
  plan: ResearchPlan,
  iteration: number,
  max: number,
): AgentTask[] {
  const seen = new Set(existing.map((t) => queryKey(t.query)));
  const aspectIds = new Set(plan.aspects.map((a) => a.id));
  const tasks: AgentTask[] = [];
  for (const item of proposed) {
    if (tasks.length >= max) break;
    const query = sanitizeText(item.query, 380).replace(/\s+/g, " ");
    const key = queryKey(query);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    tasks.push({
      key: `t${existing.length + tasks.length + 1}`,
      query,
      purpose: sanitizeText(item.purpose, 300),
      aspectId: aspectIds.has(item.aspectId) ? item.aspectId : null,
      iteration,
      status: "PENDING",
      resultCount: 0,
      error: null,
    });
  }
  return tasks;
}

export function planNode(ctx: AgentContext) {
  return async (state: ResearchStateType): Promise<ResearchStateUpdate> => {
    await enterStage(ctx, "PLAN");
    const current = state.plan!;
    const max = ctx.budget.limits.queriesPerIteration;
    const result = await ask(ctx, planPrompt(state.query, state.instructions, current, max), planSchema, "research_plan");

    let tasks = toTasks(result.queries, [], current, 1, max);
    if (tasks.length === 0) {
      tasks = toTasks([{ query: state.query, purpose: "Search the request directly", aspectId: "A1" }], [], current, 1, 1);
    }
    const plan = { ...current, sourceStrategy: sanitizeText(result.sourceStrategy, 600) };
    await ctx.store.savePlan(plan);
    await ctx.store.saveTasks(tasks);
    await ctx.store.appendEvent("plan.created", { aspects: plan.aspects.length, queries: tasks.map((t) => t.query) });
    return { plan, tasks, stage: "PLAN" };
  };
}
