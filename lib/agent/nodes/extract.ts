import { ProviderError } from "../../errors";
import { mapLimit } from "../../retry";
import { mergeFindings, type RawFinding } from "../../research/findings";
import type { AgentSource } from "../../research/model";
import { extractionPrompt } from "../../research/prompts";
import { extractionSchema } from "../../research/schemas";
import { keywords, selectPassages } from "../../research/sources";
import { ask, enterStage, type AgentContext } from "../context";
import type { ResearchStateType, ResearchStateUpdate } from "../state";

const PER_SOURCE_CHARS = 8000;
const BATCH_CHARS = 32_000;

function batches(sources: AgentSource[], passages: Map<number, string>): AgentSource[][] {
  const result: AgentSource[][] = [];
  let current: AgentSource[] = [];
  let size = 0;
  for (const source of sources) {
    const length = passages.get(source.ref)!.length;
    if (current.length > 0 && (size + length > BATCH_CHARS || current.length >= 6)) {
      result.push(current);
      current = [];
      size = 0;
    }
    current.push(source);
    size += length;
  }
  if (current.length > 0) result.push(current);
  return result;
}

export function extractNode(ctx: AgentContext) {
  return async (state: ResearchStateType): Promise<ResearchStateUpdate> => {
    await enterStage(ctx, "EXTRACT");
    const plan = state.plan!;
    const terms = keywords(`${state.query} ${plan.aspects.map((a) => a.name).join(" ")}`);
    const fresh = state.sources.filter((s) => !s.processed);
    const passages = new Map(fresh.map((s) => [s.ref, selectPassages(s.content, terms, PER_SOURCE_CHARS)]));

    const raw: RawFinding[] = [];
    const processed = new Set<number>();
    const warnings: string[] = [];
    let failed = 0;
    let lastError: unknown;
    const work = batches(fresh, passages);

    await mapLimit(work, 2, async (batch) => {
      ctx.signal.throwIfAborted();
      if (ctx.budget.tokenOrTimeExhausted()) return;
      try {
        const prompt = extractionPrompt(state.query, plan.aspects, batch, batch.map((s) => passages.get(s.ref)!));
        const result = await ask(ctx, prompt, extractionSchema, "findings", 24_000);
        // A batch may only cite its own sources.
        const allowed = new Set(batch.map((s) => s.ref));
        raw.push(...result.findings.map((f) => ({ ...f, evidence: f.evidence.filter((e) => allowed.has(e.sourceRef)) })));
        batch.forEach((s) => processed.add(s.ref));
      } catch (error) {
        ctx.signal.throwIfAborted();
        if (!(error instanceof ProviderError)) throw error;
        failed++;
        lastError = error;
        const message = `Could not analyse ${batch.length} source(s): ${error.message}`;
        warnings.push(message);
        await ctx.store.appendEvent("warning", { message });
      }
    });

    if (failed > 0 && failed === work.length && state.findings.length === 0) throw lastError;

    const aspectIds = new Set(plan.aspects.map((a) => a.id));
    const { findings, rejected } = mergeFindings(state.findings, raw, state.sources, aspectIds);
    await ctx.store.saveFindings(findings);
    await ctx.store.appendEvent("findings.extracted", {
      added: findings.length - state.findings.length,
      total: findings.length,
      rejected,
      sourcesAnalysed: processed.size,
    });

    return {
      findings,
      sources: state.sources.map((s) => (processed.has(s.ref) ? { ...s, processed: true } : s)),
      warnings,
      stage: "EXTRACT",
    };
  };
}
