import { ProviderError, publicErrorMessage } from "../../errors";
import { mapLimit } from "../../retry";
import type { AgentSource, AgentTask } from "../../research/model";
import { keywords, MAX_SOURCE_CONTENT, selectPassages, toCandidate } from "../../research/sources";
import { sanitizeText } from "../../security/untrusted";
import { dedupeKey, parsePublicUrl } from "../../security/url";
import { enterStage, type AgentContext } from "../context";
import type { ResearchStateType, ResearchStateUpdate } from "../state";

const SEARCH_CONCURRENCY = 3;
const THIN_CONTENT = 800;

const contentKey = (content: string) => content.toLowerCase().replace(/\s+/g, "").slice(0, 2000);

function keyOf(raw: string): string {
  const url = parsePublicUrl(raw);
  return url ? dedupeKey(url) : raw;
}

export function searchNode(ctx: AgentContext) {
  return async (state: ResearchStateType): Promise<ResearchStateUpdate> => {
    await enterStage(ctx, "SEARCH");
    const { limits } = ctx.budget;
    const tasks = state.tasks.map((t) => ({ ...t }));
    const sources = new Map(state.sources.map((s) => [s.ref, s]));
    const seenContent = new Map(state.sources.map((s) => [contentKey(s.content), s.urlHash]));
    const warnings: string[] = [];
    let failures = 0;
    let lastError: unknown;

    // Source insertion is serialised so refs and the source cap stay consistent.
    let queue: Promise<unknown> = Promise.resolve();
    const serial = <T>(fn: () => Promise<T>): Promise<T> => {
      const result = queue.then(fn);
      queue = result.catch(() => {});
      return result;
    };

    const pending = tasks.filter((t) => t.status === "PENDING" || t.status === "RUNNING");

    const run = async (task: AgentTask) => {
      ctx.signal.throwIfAborted();
      if (ctx.budget.tokenOrTimeExhausted() || !ctx.budget.reserveToolCall()) {
        task.status = "SKIPPED";
        task.error = "Skipped: research budget reached";
        await ctx.store.saveTasks([task]);
        await ctx.store.appendEvent("task.skipped", { key: task.key, query: task.query });
        return;
      }

      let outcome: "search" | "cached" | "failed" = "failed";
      try {
        task.status = "RUNNING";
        await ctx.store.saveTasks([task]);
        await ctx.store.appendEvent("task.started", { key: task.key, query: task.query });

        const response = await ctx.search.search(task.query, {
          maxResults: limits.resultsPerQuery,
          depth: limits.searchDepth,
          signal: ctx.signal,
        });
        outcome = response.cached ? "cached" : "search";

        const terms = keywords(`${state.query} ${task.query}`);
        let added = 0;
        await serial(async () => {
          for (const result of [...response.results].sort((a, b) => b.score - a.score)) {
            if (sources.size >= limits.maxSources) break;
            const candidate = toCandidate(result, terms);
            if (!candidate || !candidate.content) continue;
            // The same text republished at another address adds no independent evidence.
            const fingerprint = contentKey(candidate.content);
            const owner = seenContent.get(fingerprint);
            if (owner && owner !== candidate.urlHash) continue;
            const { source, isNew } = await ctx.store.addSource(candidate);
            if (sources.has(source.ref)) continue;
            sources.set(source.ref, source);
            seenContent.set(fingerprint, source.urlHash);
            added++;
            if (isNew) {
              await ctx.store.appendEvent("source.added", { ref: source.ref, title: source.title, domain: source.domain });
            }
          }
        });

        task.status = "COMPLETED";
        task.resultCount = response.results.length;
        task.error = null;
        await ctx.store.saveTasks([task]);
        await ctx.store.appendEvent("task.completed", {
          key: task.key,
          query: task.query,
          results: response.results.length,
          newSources: added,
          cached: response.cached,
        });
      } catch (error) {
        ctx.signal.throwIfAborted();
        if (!(error instanceof ProviderError)) throw error;
        failures++;
        lastError = error;
        task.status = "FAILED";
        task.error = publicErrorMessage(error);
        warnings.push(`Search "${task.query}" failed: ${task.error}`);
        await ctx.store.saveTasks([task]);
        await ctx.store.appendEvent("task.failed", { key: task.key, query: task.query, error: task.error });
      } finally {
        ctx.budget.settleToolCall(outcome);
        await ctx.store.saveUsage(ctx.budget.snapshot());
      }
    };

    await mapLimit(pending, SEARCH_CONCURRENCY, run);

    // With nothing at all to work from, fail so the run can be resumed later.
    if (sources.size === 0 && failures > 0 && failures === pending.length) throw lastError;

    await retrievePages(ctx, state.query, sources, warnings);

    return { tasks, sources: [...sources.values()].sort((a, b) => a.ref - b.ref), warnings, stage: "SEARCH" };
  };
}

/** Fetches full text, via the provider, for promising sources that only came with a snippet. */
async function retrievePages(ctx: AgentContext, query: string, sources: Map<number, AgentSource>, warnings: string[]) {
  const used = ctx.budget.snapshot().extractCalls * 5;
  const room = Math.max(0, ctx.budget.limits.maxPageExtractions - used);
  const thin = [...sources.values()]
    .filter((s) => !s.processed && s.content.length < THIN_CONTENT)
    .sort((a, b) => b.relevanceScore + b.qualityScore - (a.relevanceScore + a.qualityScore))
    .slice(0, room);

  for (let i = 0; i < thin.length; i += 5) {
    ctx.signal.throwIfAborted();
    if (ctx.budget.tokenOrTimeExhausted() || !ctx.budget.reserveToolCall()) break;
    const batch = thin.slice(i, i + 5);
    let outcome: "extract" | "failed" = "failed";
    try {
      const pages = await ctx.search.extract(batch.map((s) => s.url), { signal: ctx.signal });
      outcome = "extract";
      const byKey = new Map(pages.map((p) => [keyOf(p.url), p.content]));
      let retrieved = 0;
      for (const source of batch) {
        const text = byKey.get(keyOf(source.url));
        if (!text) continue;
        const content = selectPassages(sanitizeText(text, 200_000), keywords(query), MAX_SOURCE_CONTENT);
        if (content.length <= source.content.length) continue;
        sources.set(source.ref, { ...source, content });
        await ctx.store.updateSourceContent(source.ref, content);
        retrieved++;
      }
      await ctx.store.appendEvent("pages.retrieved", { requested: batch.length, retrieved });
    } catch (error) {
      ctx.signal.throwIfAborted();
      if (!(error instanceof ProviderError)) throw error;
      warnings.push(`Page retrieval failed: ${error.message}`);
      await ctx.store.appendEvent("warning", { message: `Page retrieval failed: ${error.message}` });
    } finally {
      ctx.budget.settleToolCall(outcome);
      await ctx.store.saveUsage(ctx.budget.snapshot());
    }
  }
}
