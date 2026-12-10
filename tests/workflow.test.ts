import { MemorySaver } from "@langchain/langgraph";
import { describe, expect, it } from "vitest";
import { runResearchGraph } from "@/lib/agent/graph";
import { ProviderError } from "@/lib/errors";
import { context, fakeLLM, fakeSearch, PAGE } from "./helpers/fakes";

const input = { query: "Compare model accuracy", instructions: "" };

const needsMore = (round: { n: number }) => () => {
  round.n++;
  return {
    aspects: [{ aspectId: "A1", status: "partial", note: "more needed" }],
    gaps: ["licensing"],
    contradictions: [],
    sufficient: false,
    followUpQueries: [{ query: `follow up ${round.n}`, purpose: "gap", aspectId: "A1" }],
  };
};

describe("research workflow", () => {
  it("runs end to end and publishes a cited report", async () => {
    const { llm, calls } = fakeLLM();
    const { search } = fakeSearch();
    const { ctx, store, budget } = context({ llm, search });

    const { state } = await runResearchGraph(ctx, new MemorySaver(), "t1", input);

    expect(state.stopReason).toBe("coverage_sufficient");
    expect(state.findings).toHaveLength(2);
    expect(store.report?.markdown).toContain("[\\[1\\]](<https://site1.example.com/model>)");
    expect(store.report?.markdown).toContain("## References");
    expect(calls).toEqual(["understanding", "research_plan", "findings", "coverage", "report", "claim_verification"]);
    expect(store.eventTypes()).toContain("report.completed");
    expect(budget.snapshot()).toMatchObject({ searchCalls: 1, llmCalls: 6 });
  });

  it("searches again while there are gaps, and stops at the round limit", async () => {
    const round = { n: 0 };
    const { llm } = fakeLLM({ handlers: { coverage: needsMore(round) } });
    const { search, queries } = fakeSearch();
    const { ctx } = context({ llm, search, limits: { maxIterations: 3 } });

    const { state } = await runResearchGraph(ctx, new MemorySaver(), "t2", input);

    expect(queries).toEqual(["model accuracy benchmark", "follow up 1", "follow up 2"]);
    expect(state.iteration).toBe(3);
    expect(state.stopReason).toBe("max_iterations");
    expect(state.report).toContain("Research stopped early");
  });

  it("never exceeds the tool call limit", async () => {
    const { llm } = fakeLLM({ handlers: { coverage: needsMore({ n: 0 }) } });
    const { search, queries } = fakeSearch();
    const { ctx } = context({ llm, search, limits: { maxIterations: 50, maxToolCalls: 2 } });

    const { state } = await runResearchGraph(ctx, new MemorySaver(), "t3", input);

    expect(queries).toHaveLength(2);
    expect(state.stopReason).toBe("tool_call_limit");
  });

  it("does not repeat queries it has already run", async () => {
    const { llm } = fakeLLM({
      handlers: {
        coverage: () => ({
          aspects: [{ aspectId: "A1", status: "partial", note: "" }],
          gaps: [],
          contradictions: [],
          sufficient: false,
          followUpQueries: [{ query: "Model Accuracy Benchmark!", purpose: "again", aspectId: "A1" }],
        }),
      },
    });
    const { search, queries } = fakeSearch();
    const { ctx } = context({ llm, search });

    const { state } = await runResearchGraph(ctx, new MemorySaver(), "t4", input);

    expect(queries).toHaveLength(1);
    expect(state.stopReason).toBe("no_new_queries");
  });

  it("discards findings whose quote is not in the source and writes no unsupported report", async () => {
    const { llm, calls } = fakeLLM({
      handlers: {
        findings: () => ({
          findings: [{ aspectId: "A1", claim: "Invented.", evidence: [{ sourceRef: 1, quote: "This sentence is not on the page." }] }],
        }),
      },
    });
    const { search } = fakeSearch();
    const { ctx, store } = context({ llm, search, limits: { maxIterations: 1 } });

    const { state } = await runResearchGraph(ctx, new MemorySaver(), "t5", input);

    expect(state.findings).toHaveLength(0);
    expect(calls).not.toContain("report");
    expect(store.report?.markdown).toContain("did not collect enough verifiable evidence");
  });

  it("resumes from the failed step without repeating completed work", async () => {
    const checkpointer = new MemorySaver();
    let broken = true;
    const { llm, calls } = fakeLLM({
      handlers: {
        coverage: () => {
          if (broken) throw new Error("simulated crash");
          return { aspects: [{ aspectId: "A1", status: "covered", note: "" }], gaps: [], contradictions: [], sufficient: true, followUpQueries: [] };
        },
      },
    });
    const { search, queries } = fakeSearch();
    const first = context({ llm, search });
    await expect(runResearchGraph(first.ctx, checkpointer, "t6", input)).rejects.toThrow("simulated crash");

    broken = false;
    const second = context({ llm, search, store: first.store });
    const { resumed } = await runResearchGraph(second.ctx, checkpointer, "t6", input);

    expect(resumed).toBe(true);
    expect(queries).toHaveLength(1);
    expect(calls.filter((c) => c === "understanding")).toHaveLength(1);
    expect(second.store.report).not.toBeNull();
  });

  it("fails resumably when every search fails", async () => {
    const { llm } = fakeLLM();
    const { search } = fakeSearch({
      fail: () => new ProviderError("The search service rejected the API key.", { provider: "search", retryable: false }),
    });
    const { ctx, store } = context({ llm, search });

    await expect(runResearchGraph(ctx, new MemorySaver(), "t7", input)).rejects.toThrow("rejected the API key");
    expect(store.eventTypes()).toContain("task.failed");
    expect(store.report).toBeNull();
  });

  it("does not charge failed searches against the tool budget", async () => {
    const { llm } = fakeLLM();
    const { search } = fakeSearch({
      fail: () => new ProviderError("down", { provider: "search", retryable: false }),
    });
    const { ctx, budget } = context({ llm, search });

    await expect(runResearchGraph(ctx, new MemorySaver(), "t9", input)).rejects.toThrow("down");
    expect(budget.snapshot().searchCalls).toBe(0);
  });

  it("does not redo a run whose report is already written", async () => {
    const checkpointer = new MemorySaver();
    const { llm, calls } = fakeLLM();
    const { search } = fakeSearch();
    await runResearchGraph(context({ llm, search }).ctx, checkpointer, "t10", input);
    const before = calls.length;

    const { state } = await runResearchGraph(context({ llm, search }).ctx, checkpointer, "t10", input);

    expect(calls).toHaveLength(before);
    expect(state.report).toContain("## References");
  });

  it("fetches full page text for results that arrive as short snippets", async () => {
    const { llm } = fakeLLM();
    const { search } = fakeSearch();
    const requested: string[] = [];
    const thin: typeof search = {
      ...search,
      async search(query, options) {
        const response = await search.search(query, options);
        return { ...response, results: response.results.map((r) => ({ ...r, content: `Short snippet from ${r.url}`, snippet: "" })) };
      },
      async extract(urls) {
        requested.push(...urls);
        return urls.map((url) => ({ url, content: PAGE(Number(/site(\d+)/.exec(url)![1])) }));
      },
    };
    const { ctx, budget } = context({ llm, search: thin });

    const { state } = await runResearchGraph(ctx, new MemorySaver(), "t11", input);

    expect(requested).toHaveLength(2);
    expect(state.findings).toHaveLength(2);
    expect(budget.snapshot().extractCalls).toBe(1);
  });

  it("stops promptly when cancelled", async () => {
    const controller = new AbortController();
    const { llm } = fakeLLM();
    const { search } = fakeSearch({
      fail: () => {
        controller.abort("cancelled");
        return new Error("aborted");
      },
    });
    const { ctx, store } = context({ llm, search, signal: controller.signal });

    await expect(runResearchGraph(ctx, new MemorySaver(), "t8", input)).rejects.toBeDefined();
    expect(store.report).toBeNull();
  });
});
