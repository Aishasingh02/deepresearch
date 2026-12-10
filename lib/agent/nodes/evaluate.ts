import type { AspectStatus, Coverage, ResearchPlan } from "@/types/research";
import { ProviderError } from "../../errors";
import type { AgentFinding, AgentSource } from "../../research/model";
import { coveragePrompt } from "../../research/prompts";
import { coverageSchema } from "../../research/schemas";
import { sanitizeText } from "../../security/untrusted";
import { ask, enterStage, type AgentContext } from "../context";
import type { ResearchStateType, ResearchStateUpdate } from "../state";
import { toTasks } from "./plan";

export const STOP_REASONS: Record<string, string> = {
  coverage_sufficient: "Coverage was judged sufficient",
  max_iterations: "The maximum number of research rounds was reached",
  tool_call_limit: "The search call limit was reached",
  token_limit: "The token budget was reached",
  time_limit: "The time budget was reached",
  source_limit: "The source limit was reached",
  no_new_queries: "There were no new queries worth running",
};

/**
 * Combines the model's judgement with facts from the evidence: an aspect without
 * findings is missing, and one backed by a single domain is only partly covered.
 */
export function buildCoverage(
  plan: ResearchPlan,
  findings: AgentFinding[],
  sources: AgentSource[],
  judged: { aspects: { aspectId: string; status: AspectStatus; note: string }[] } | null,
): Coverage["aspects"] {
  const domainOfRef = new Map(sources.map((s) => [s.ref, s.domain]));
  return plan.aspects.map((aspect) => {
    const own = findings.filter((f) => f.aspectId === aspect.id);
    const domains = new Set(own.flatMap((f) => f.evidence.map((e) => domainOfRef.get(e.sourceRef))));
    const verdict = judged?.aspects.find((a) => a.aspectId === aspect.id);
    let status: AspectStatus = verdict?.status ?? (domains.size >= 2 ? "covered" : "partial");
    let note = sanitizeText(verdict?.note ?? "", 400);
    if (own.length === 0) {
      status = "missing";
      note ||= "No supporting findings.";
    } else if (domains.size < 2 && status === "covered") {
      status = "partial";
      note = `${note} Relies on a single source.`.trim();
    }
    return { aspectId: aspect.id, status, note, domainCount: domains.size };
  });
}

export const coverageScore = (aspects: Coverage["aspects"]) =>
  Math.round(
    (aspects.reduce((sum, a) => sum + (a.status === "covered" ? 1 : a.status === "partial" ? 0.5 : 0), 0) /
      Math.max(1, aspects.length)) *
      100,
  );

export function evaluateNode(ctx: AgentContext) {
  return async (state: ResearchStateType): Promise<ResearchStateUpdate> => {
    await enterStage(ctx, "EVALUATE");
    const plan = state.plan!;
    const { limits } = ctx.budget;
    const iteration = state.iteration + 1;
    const warnings: string[] = [];

    let judged: Awaited<ReturnType<typeof coverageSchema.parseAsync>> | null = null;
    if (!ctx.budget.tokenOrTimeExhausted()) {
      try {
        const prompt = coveragePrompt(
          state.query,
          plan,
          state.findings,
          state.sources,
          state.tasks.map((t) => t.query),
          limits.queriesPerIteration,
        );
        judged = await ask(ctx, prompt, coverageSchema, "coverage");
      } catch (error) {
        ctx.signal.throwIfAborted();
        if (!(error instanceof ProviderError)) throw error;
        warnings.push(`Coverage assessment failed: ${error.message}`);
        await ctx.store.appendEvent("warning", { message: `Coverage assessment failed: ${error.message}` });
      }
    }

    const aspects = buildCoverage(plan, state.findings, state.sources, judged);
    const knownRefs = new Set(state.sources.map((s) => s.ref));
    const coverage: Coverage = {
      overall: coverageScore(aspects),
      sufficient: Boolean(judged?.sufficient) && aspects.every((a) => a.status !== "missing"),
      aspects,
      gaps: judged
        ? judged.gaps.slice(0, 10).map((g) => sanitizeText(g, 400))
        : (state.coverage?.gaps ?? []),
      contradictions: judged
        ? judged.contradictions.slice(0, 10).map((c) => ({
            topic: sanitizeText(c.topic, 200),
            description: sanitizeText(c.description, 600),
            sourceRefs: c.sourceRefs.filter((r) => knownRefs.has(r)),
          }))
        : (state.coverage?.contradictions ?? []),
    };

    let stopReason: string | null = null;
    let nextTasks: ReturnType<typeof toTasks> = [];
    const singleSourced = aspects.filter((a) => a.status === "partial" && a.domainCount < 2);

    if (coverage.sufficient && singleSourced.length === 0) stopReason = "coverage_sufficient";
    else if (iteration >= limits.maxIterations) stopReason = coverage.sufficient ? "coverage_sufficient" : "max_iterations";
    else stopReason = ctx.budget.exhausted() ?? (state.sources.length >= limits.maxSources ? "source_limit" : null);

    if (!stopReason) {
      // Weak aspects get a corroboration query if the model proposed none.
      const proposed = judged?.followUpQueries.length
        ? judged.followUpQueries
        : aspects
            .filter((a) => a.status !== "covered")
            .map((a) => ({
              aspectId: a.aspectId,
              query: `${plan.title} ${plan.aspects.find((x) => x.id === a.aspectId)!.name}`,
              purpose: "Find additional independent sources",
            }));
      nextTasks = toTasks(proposed, state.tasks, plan, iteration + 1, limits.queriesPerIteration);
      if (nextTasks.length === 0) stopReason = coverage.sufficient ? "coverage_sufficient" : "no_new_queries";
    }

    if (nextTasks.length > 0) await ctx.store.saveTasks(nextTasks);
    await ctx.store.saveCoverage(coverage, iteration, stopReason);
    await ctx.store.appendEvent("coverage.assessed", {
      iteration,
      overall: coverage.overall,
      gaps: coverage.gaps.length,
      contradictions: coverage.contradictions.length,
      decision: stopReason ? "write_report" : "search_again",
      reason: stopReason ? STOP_REASONS[stopReason] : `${nextTasks.length} follow-up searches planned`,
    });

    return { coverage, iteration, stopReason, tasks: [...state.tasks, ...nextTasks], warnings, stage: "EVALUATE" };
  };
}
