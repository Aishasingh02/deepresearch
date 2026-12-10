import type { ResearchLimits, UsageCounters } from "@/types/research";
import type { TokenUsage } from "../llm/types";

export const emptyUsage = (): UsageCounters => ({
  inputTokens: 0,
  outputTokens: 0,
  llmCalls: 0,
  searchCalls: 0,
  extractCalls: 0,
  cacheHits: 0,
  activeMs: 0,
});

/** Share of the token and time budget research may use; the rest is for writing the report. */
const RESEARCH_SHARE = 0.7;

/**
 * Tracks consumption across the whole session, including earlier attempts, so a
 * resumed run cannot spend the limits twice.
 */
export class Budget {
  private readonly counters: UsageCounters;
  private readonly startedAt: number;
  private reservedToolCalls = 0;

  constructor(
    readonly limits: ResearchLimits,
    initial: UsageCounters = emptyUsage(),
    private readonly now: () => number = Date.now,
  ) {
    this.counters = { ...initial };
    this.startedAt = now();
  }

  snapshot(): UsageCounters {
    return { ...this.counters, activeMs: this.counters.activeMs + (this.now() - this.startedAt) };
  }

  addTokens(usage: TokenUsage): void {
    this.counters.inputTokens += usage.inputTokens;
    this.counters.outputTokens += usage.outputTokens;
    this.counters.llmCalls += 1;
  }

  private get toolCalls(): number {
    return this.counters.searchCalls + this.counters.extractCalls;
  }

  /** Claims one tool call up front so parallel searches cannot overshoot the limit. */
  reserveToolCall(): boolean {
    if (this.toolCalls + this.reservedToolCalls >= this.limits.maxToolCalls) return false;
    this.reservedToolCalls += 1;
    return true;
  }

  /**
   * Failed calls are not charged: otherwise resuming after an outage would find
   * the budget spent. Attempts within a run are bounded by the task list.
   */
  settleToolCall(outcome: "search" | "extract" | "cached" | "failed"): void {
    this.reservedToolCalls = Math.max(0, this.reservedToolCalls - 1);
    if (outcome === "search") this.counters.searchCalls += 1;
    else if (outcome === "extract") this.counters.extractCalls += 1;
    else if (outcome === "cached") this.counters.cacheHits += 1;
  }

  /** The reason further research must stop, or null if there is budget left. */
  exhausted(): "tool_call_limit" | "token_limit" | "time_limit" | null {
    const used = this.snapshot();
    if (this.toolCalls >= this.limits.maxToolCalls) return "tool_call_limit";
    return this.tokenOrTimeExhausted(used);
  }

  tokenOrTimeExhausted(used = this.snapshot()): "token_limit" | "time_limit" | null {
    if (used.inputTokens + used.outputTokens >= this.limits.maxTokens * RESEARCH_SHARE) return "token_limit";
    if (used.activeMs >= this.limits.maxDurationMs * RESEARCH_SHARE) return "time_limit";
    return null;
  }

  /** True while there is room for optional work such as claim verification. */
  hasTokenHeadroom(): boolean {
    const used = this.snapshot();
    return used.inputTokens + used.outputTokens < this.limits.maxTokens;
  }
}
