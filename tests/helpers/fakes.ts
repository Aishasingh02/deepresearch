import type { z } from "zod";
import { Budget } from "@/lib/agent/budget";
import type { AgentContext } from "@/lib/agent/context";
import { resolveLimits } from "@/lib/agent/limits";
import type { LLMProvider, LLMRequest } from "@/lib/llm/types";
import type { AgentSource, AgentTask } from "@/lib/research/model";
import type { ResearchStore } from "@/lib/research/store";
import type { SearchProvider } from "@/lib/search/types";
import type { CitationValidation, ResearchLimits } from "@/types/research";

export const PAGE = (n: number) =>
  `Model number ${n} reaches ${60 + n}.5% accuracy on the public benchmark according to its authors. ` +
  "It is distributed under a permissive license. ".repeat(20);

export class MemoryStore implements ResearchStore {
  sources: AgentSource[] = [];
  tasks = new Map<string, AgentTask>();
  events: { type: string; payload: Record<string, unknown> }[] = [];
  report: { markdown: string; validation: CitationValidation; citedRefs: number[] } | null = null;

  async setStage() {}
  async savePlan() {}
  async saveTasks(tasks: AgentTask[]) {
    for (const t of tasks) this.tasks.set(t.key, { ...t });
  }
  async addSource(candidate: Parameters<ResearchStore["addSource"]>[0]) {
    const existing = this.sources.find((s) => s.urlHash === candidate.urlHash);
    if (existing) return { source: existing, isNew: false };
    const source = { ...candidate, ref: this.sources.length + 1, retrievedAt: new Date().toISOString(), processed: false };
    this.sources.push(source);
    return { source, isNew: true };
  }
  async updateSourceContent() {}
  async saveFindings() {}
  async saveCoverage() {}
  async saveReport(markdown: string, validation: CitationValidation, citedRefs: number[]) {
    this.report = { markdown, validation, citedRefs };
  }
  async saveUsage() {}
  async appendEvent(type: string, payload: Record<string, unknown>) {
    this.events.push({ type, payload });
  }
  eventTypes = () => this.events.map((e) => e.type);
}

type Handler = (request: LLMRequest & { schemaName: string }) => unknown;

export interface FakeLLMOptions {
  /** Override the reply for a given structured call. */
  handlers?: Record<string, Handler>;
  report?: string;
}

export function fakeLLM(options: FakeLLMOptions = {}) {
  const calls: string[] = [];
  const defaults: Record<string, Handler> = {
    understanding: () => ({
      title: "Model comparison",
      objective: "Compare the models.",
      aspects: [{ name: "Accuracy", description: "Benchmark results" }],
      informationNeeds: ["scores"],
      timeSensitive: true,
    }),
    research_plan: () => ({
      sourceStrategy: "Primary sources",
      queries: [{ query: "model accuracy benchmark", purpose: "scores", aspectId: "A1" }],
    }),
    // Quotes whatever sources are in the prompt, copying their first sentence.
    findings: (request) => ({
      findings: [...request.input.matchAll(/id="source (\d+)">[\s\S]*?(Model number (\d+) reaches [^.]*\.5% [^.]*\.)/g)].map(
        (m) => ({
          aspectId: "A1",
          claim: `Model number ${m[3]} reaches ${60 + Number(m[3])}.5% accuracy.`,
          evidence: [{ sourceRef: Number(m[1]), quote: m[2] }],
        }),
      ),
    }),
    coverage: () => ({
      aspects: [{ aspectId: "A1", status: "covered", note: "ok" }],
      gaps: [],
      contradictions: [],
      sufficient: true,
      followUpQueries: [],
    }),
    claim_verification: () => ({ results: [] }),
  };

  const llm: LLMProvider = {
    model: "fake",
    async generateStructured<T>(request: LLMRequest & { schema: z.ZodType<T>; schemaName: string }): Promise<T> {
      calls.push(request.schemaName);
      request.onUsage({ inputTokens: 100, outputTokens: 50 });
      const handler = options.handlers?.[request.schemaName] ?? defaults[request.schemaName];
      return request.schema.parse(await handler(request));
    },
    async streamText(request) {
      calls.push("report");
      request.onUsage({ inputTokens: 500, outputTokens: 400 });
      const text = options.report ?? "## Executive Summary\n\nModel number 1 reaches 61.5% accuracy [S1].";
      request.onDelta(text);
      return { text, truncated: false };
    },
  };
  return { llm, calls };
}

export function fakeSearch(options: { fail?: () => Error | null } = {}) {
  const queries: string[] = [];
  let counter = 0;
  const search: SearchProvider = {
    name: "fake",
    async search(query) {
      queries.push(query);
      const error = options.fail?.();
      if (error) throw error;
      const results = [1, 2].map(() => {
        const n = ++counter;
        return {
          url: `https://site${n}.example.com/model`,
          title: `Page ${n}`,
          snippet: PAGE(n).slice(0, 200),
          content: PAGE(n),
          score: 0.9,
          publishedAt: null,
        };
      });
      return { results, cached: false };
    },
    async extract() {
      return [];
    },
  };
  return { search, queries };
}

export function context(
  parts: Pick<AgentContext, "llm" | "search"> & {
    store?: MemoryStore;
    limits?: Partial<ResearchLimits>;
    signal?: AbortSignal;
  },
) {
  const store = parts.store ?? new MemoryStore();
  const budget = new Budget({ ...resolveLimits("STANDARD"), ...parts.limits });
  const drafts: string[] = [];
  const ctx: AgentContext = {
    llm: parts.llm,
    search: parts.search,
    store,
    budget,
    signal: parts.signal ?? new AbortController().signal,
    onDraft: (m) => drafts.push(m.type === "reset" ? "" : m.text),
  };
  return { ctx, store, budget, drafts };
}
