import type { z } from "zod";
import type { DraftMessage, ResearchStage } from "@/types/research";
import type { LLMProvider } from "../llm/types";
import type { ResearchStore } from "../research/store";
import type { SearchProvider } from "../search/types";
import type { Budget } from "./budget";

export interface AgentContext {
  llm: LLMProvider;
  search: SearchProvider;
  store: ResearchStore;
  budget: Budget;
  signal: AbortSignal;
  /** Report text as it is written. Not persisted. */
  onDraft: (message: DraftMessage) => void;
}

export async function enterStage(ctx: AgentContext, stage: ResearchStage): Promise<void> {
  ctx.signal.throwIfAborted();
  await ctx.store.setStage(stage);
  await ctx.store.appendEvent("stage.started", { stage });
}

/** Structured model call with usage recorded against the budget. */
export async function ask<T>(
  ctx: AgentContext,
  prompt: { instructions: string; input: string },
  schema: z.ZodType<T>,
  schemaName: string,
  // A ceiling, not a target. Reasoning tokens count against it.
  maxOutputTokens = 16_000,
): Promise<T> {
  try {
    return await ctx.llm.generateStructured({
      ...prompt,
      schema,
      schemaName,
      maxOutputTokens,
      signal: ctx.signal,
      onUsage: (usage) => ctx.budget.addTokens(usage),
    });
  } finally {
    await ctx.store.saveUsage(ctx.budget.snapshot());
  }
}
