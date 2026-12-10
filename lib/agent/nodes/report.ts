import type { CitationValidation } from "@/types/research";
import { renderReport, validateDraft, type CitedSentence } from "../../citations/validate";
import { ProviderError } from "../../errors";
import type { AgentFinding, AgentSource } from "../../research/model";
import { reportPrompt, verificationPrompt } from "../../research/prompts";
import { verificationSchema } from "../../research/schemas";
import { keywords, selectPassages } from "../../research/sources";
import { sanitizeText } from "../../security/untrusted";
import { ask, enterStage, type AgentContext } from "../context";
import type { ResearchStateType, ResearchStateUpdate } from "../state";
import { STOP_REASONS } from "./evaluate";

const MAX_VERIFIED_CLAIMS = 30;

/** Written without the model when nothing could be verified, so nothing is invented. */
function insufficientEvidenceReport(state: ResearchStateType): string {
  const searched = state.tasks.map((t) => `- ${t.query}`).join("\n");
  const problems = [...new Set(state.warnings)].slice(0, 5).map((w) => `- ${w}`).join("\n");
  return `## Executive Summary

The research did not collect enough verifiable evidence to answer this question. No conclusions are drawn.

## Limitations and Uncertainties

Sources retrieved: ${state.sources.length}. Verifiable findings: 0.
${problems ? `\nProblems encountered:\n\n${problems}\n` : ""}
Searches attempted:

${searched}

## Conclusion

Try a more specific question, name the products or period you care about, or use a deeper research mode.`;
}

export function synthesizeNode(ctx: AgentContext) {
  return async (state: ResearchStateType): Promise<ResearchStateUpdate> => {
    await enterStage(ctx, "SYNTHESIZE");
    ctx.onDraft({ type: "reset" });

    if (state.findings.length === 0) {
      const draft = insufficientEvidenceReport(state);
      ctx.onDraft({ type: "delta", text: draft });
      return { draft, draftTruncated: false, stage: "SYNTHESIZE" };
    }

    const { reportWords } = ctx.budget.limits;
    const prompt = reportPrompt({
      query: state.query,
      instructions: state.instructions,
      plan: state.plan!,
      findings: state.findings,
      sources: state.sources,
      coverage: state.coverage,
      words: reportWords,
      stopReason: state.stopReason ? STOP_REASONS[state.stopReason] : null,
    });
    try {
      const { text, truncated } = await ctx.llm.streamText({
        ...prompt,
        // Leaves room for reasoning tokens, which count against this limit.
        maxOutputTokens: reportWords[1] * 3 + 6000,
        signal: ctx.signal,
        onUsage: (usage) => ctx.budget.addTokens(usage),
        onDelta: (delta) => ctx.onDraft({ type: "delta", text: delta }),
        onReset: () => ctx.onDraft({ type: "reset" }),
      });
      if (!text.trim()) {
        throw new ProviderError("The language model returned an empty report.", { provider: "llm", retryable: false });
      }
      return { draft: text, draftTruncated: truncated, stage: "SYNTHESIZE" };
    } finally {
      await ctx.store.saveUsage(ctx.budget.snapshot());
    }
  };
}

function evidenceFor(claim: CitedSentence, findings: AgentFinding[], sources: AgentSource[]): string {
  const terms = keywords(claim.sentence);
  return claim.refs
    .slice(0, 3)
    .map((ref) => {
      const quotes = findings
        .flatMap((f) => f.evidence)
        .filter((e) => e.sourceRef === ref)
        .map((e) => e.quote)
        .slice(0, 8);
      const source = sources.find((s) => s.ref === ref)!;
      return `Source S${ref} (${source.title})\n${quotes.join("\n")}\n${selectPassages(source.content, terms, 2500)}`;
    })
    .join("\n\n");
}

export function validateNode(ctx: AgentContext) {
  return async (state: ResearchStateType): Promise<ResearchStateUpdate> => {
    await enterStage(ctx, "VALIDATE");
    const result = validateDraft(state.draft, state.sources);
    const validation: CitationValidation = { ...result.stats, warnings: [...result.stats.warnings], claimsChecked: 0 };
    const warnings: string[] = [];

    if (ctx.budget.limits.verifyClaims && ctx.budget.hasTokenHeadroom() && result.citedSentences.length > 0) {
      // Statements with figures are the most damaging when wrong, so check them first.
      const claims = [...result.citedSentences]
        .sort((a, b) => Number(b.hasFigures) - Number(a.hasFigures))
        .slice(0, MAX_VERIFIED_CLAIMS)
        .map((c, i) => ({ id: i + 1, sentence: c.sentence, evidence: evidenceFor(c, state.findings, state.sources) }));
      try {
        const checked = await ask(ctx, verificationPrompt(claims), verificationSchema, "claim_verification");
        validation.claimsChecked = claims.length;
        for (const item of checked.results) {
          const claim = claims.find((c) => c.id === item.id);
          if (!claim || item.verdict === "supported") continue;
          validation.warnings.push({
            kind: "unsupported-claim",
            text: claim.sentence,
            detail: `${item.verdict === "partial" ? "Partly supported" : "Not supported"}: ${sanitizeText(item.reason, 300)}`,
          });
        }
      } catch (error) {
        ctx.signal.throwIfAborted();
        if (!(error instanceof ProviderError)) throw error;
        const message = `Automated claim checking was skipped: ${error.message}`;
        warnings.push(message);
        await ctx.store.appendEvent("warning", { message });
      }
    }

    await ctx.store.appendEvent("citations.validated", {
      citedSources: validation.citedSources,
      citations: validation.citationCount,
      removed: validation.removedUnknownCitations + validation.removedUrls,
      claimsChecked: validation.claimsChecked,
      warnings: validation.warnings.length,
    });
    return { draft: result.body, citedRefs: result.citedRefs, validation, warnings, stage: "VALIDATE" };
  };
}

export function publishNode(ctx: AgentContext) {
  return async (state: ResearchStateType): Promise<ResearchStateUpdate> => {
    await enterStage(ctx, "PUBLISH");
    const notes: string[] = [];
    if (state.draftTruncated) notes.push("The report reached its length limit and may end abruptly.");
    if (state.stopReason && !["coverage_sufficient", "no_new_queries"].includes(state.stopReason)) {
      notes.push(`Research stopped early: ${STOP_REASONS[state.stopReason].toLowerCase()}. Some questions may remain open.`);
    }
    const body = notes.length ? `${state.draft}\n\n${notes.map((n) => `> ${n}`).join("\n>\n")}` : state.draft;

    const report = renderReport({ body, citedRefs: state.citedRefs }, state.sources, state.validation!);
    await ctx.store.saveReport(report, state.validation!, state.citedRefs);
    await ctx.store.saveUsage(ctx.budget.snapshot());
    await ctx.store.appendEvent("report.completed", { citedSources: state.citedRefs.length });
    return { report, stage: "PUBLISH" };
  };
}
