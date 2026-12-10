// In-process job runner: queue, concurrency limits, cancellation and heartbeats.
// Research continues after the request that started it has returned.
import type { ResearchLimits, UsageCounters } from "@/types/research";
import { getDb } from "../db/client";
import { getEnv } from "../env";
import { publicErrorMessage } from "../errors";
import { createLLMProvider } from "../llm";
import { appendEvent, createPrismaStore } from "../research/prisma-store";
import type { ResearchStore } from "../research/store";
import { createSearchProvider } from "../search";
import { publish } from "../streaming/bus";
import { Budget } from "./budget";
import { getCheckpointer } from "./checkpointer";
import { runResearchGraph } from "./graph";

const HEARTBEAT_MS = 5000;
/** A queued or running session with an older heartbeat has lost its process. */
export const STALE_AFTER_MS = 45_000;
const HARD_TIMEOUT_GRACE_MS = 5 * 60_000;

type AbortKind = "cancelled" | "timeout";

interface Job {
  sessionId: string;
  userId: string;
  controller: AbortController;
  draft: string;
}

/** Stops a cancelled run from writing anything further. */
function guarded(store: ResearchStore, signal: AbortSignal): ResearchStore {
  return new Proxy(store, {
    get(target, property: keyof ResearchStore) {
      const method = target[property] as (...args: unknown[]) => Promise<unknown>;
      return async (...args: unknown[]) => {
        if (property !== "saveUsage") signal.throwIfAborted();
        return method(...args);
      };
    },
  });
}

class JobManager {
  private readonly queue: Job[] = [];
  private readonly running = new Map<string, Job>();
  private heartbeat: NodeJS.Timeout | undefined;

  heldIds(): string[] {
    return [...this.running.keys(), ...this.queue.map((j) => j.sessionId)];
  }

  draft(sessionId: string): string | undefined {
    return this.running.get(sessionId)?.draft;
  }

  /** Adds a session that is already marked QUEUED in the database. */
  enqueue(sessionId: string, userId: string): void {
    // A run that just ended may still be winding down; the new one waits for it.
    if (this.queue.some((j) => j.sessionId === sessionId)) return;
    this.queue.push({ sessionId, userId, controller: new AbortController(), draft: "" });
    this.startHeartbeat();
    this.pump();
  }

  async cancel(sessionId: string): Promise<void> {
    const queued = this.queue.findIndex((j) => j.sessionId === sessionId);
    if (queued >= 0) this.queue.splice(queued, 1);
    const job = this.running.get(sessionId);
    if (job) {
      job.controller.abort("cancelled" satisfies AbortKind);
      return;
    }
    // Not executing here (queued, or owned by a process that is gone).
    const { count } = await getDb().researchSession.updateMany({
      where: { id: sessionId, status: { in: ["QUEUED", "RUNNING"] } },
      data: { cancelRequested: true },
    });
    if (count > 0) await appendEvent(sessionId, "run.cancelled", {}, { status: "CANCELLED" });
  }

  private pump(): void {
    const env = getEnv();
    while (this.running.size < env.MAX_CONCURRENT_RESEARCH) {
      const index = this.queue.findIndex(
        (job) =>
          !this.running.has(job.sessionId) &&
          [...this.running.values()].filter((r) => r.userId === job.userId).length < env.MAX_CONCURRENT_PER_USER,
      );
      if (index < 0) return;
      const [job] = this.queue.splice(index, 1);
      this.running.set(job.sessionId, job);
      void this.execute(job)
        .catch((error) => console.error(`[research ${job.sessionId}] runner error`, error))
        .finally(() => {
          this.running.delete(job.sessionId);
          this.pump();
        });
    }
  }

  private startHeartbeat(): void {
    if (this.heartbeat) return;
    this.heartbeat = setInterval(() => void this.beat(), HEARTBEAT_MS);
    this.heartbeat.unref?.();
  }

  private async beat(): Promise<void> {
    const ids = this.heldIds();
    if (ids.length === 0) {
      clearInterval(this.heartbeat);
      this.heartbeat = undefined;
      return;
    }
    try {
      const db = getDb();
      await db.researchSession.updateMany({ where: { id: { in: ids } }, data: { heartbeatAt: new Date() } });
      // Honour cancellations requested through another process.
      const cancelled = await db.researchSession.findMany({
        where: { id: { in: ids }, cancelRequested: true },
        select: { id: true },
      });
      for (const { id } of cancelled) this.running.get(id)?.controller.abort("cancelled" satisfies AbortKind);
    } catch (error) {
      console.error("[research] heartbeat failed", error);
    }
  }

  private async execute(job: Job): Promise<void> {
    const { sessionId, controller } = job;
    const db = getDb();
    const claimed = await db.researchSession.updateMany({
      where: { id: sessionId, status: "QUEUED" },
      data: { status: "RUNNING", attempt: { increment: 1 }, heartbeatAt: new Date(), errorMessage: null },
    });
    if (claimed.count === 0) return;

    let budget: Budget | undefined;
    let timeout: NodeJS.Timeout | undefined;
    try {
      const session = await db.researchSession.findUniqueOrThrow({ where: { id: sessionId } });
      const limits = session.limits as unknown as ResearchLimits;
      const usage: UsageCounters = {
        inputTokens: session.inputTokens,
        outputTokens: session.outputTokens,
        llmCalls: session.llmCalls,
        searchCalls: session.searchCalls,
        extractCalls: session.extractCalls,
        cacheHits: session.cacheHits,
        activeMs: session.activeMs,
      };
      budget = new Budget(limits, usage);
      timeout = setTimeout(() => controller.abort("timeout" satisfies AbortKind), limits.maxDurationMs + HARD_TIMEOUT_GRACE_MS);

      const store = guarded(createPrismaStore(sessionId), controller.signal);
      const checkpointer = await getCheckpointer();
      await runResearchGraph(
        {
          llm: createLLMProvider(),
          search: createSearchProvider(),
          store,
          budget,
          signal: controller.signal,
          onDraft: (message) => {
            if (message.type === "reset") job.draft = "";
            else job.draft += message.text;
            publish(sessionId, { kind: "draft", message });
          },
        },
        checkpointer,
        sessionId,
        { query: session.query, instructions: session.instructions },
        (resumed) => store.appendEvent("run.started", { resumed, attempt: session.attempt }),
      );

      await appendEvent(sessionId, "run.completed", {}, { status: "COMPLETED", completedAt: new Date(), ...budget.snapshot() });
      // The results are in the tables now; the checkpoint copy is no longer needed.
      await checkpointer.deleteThread(sessionId);
    } catch (error) {
      await this.recordFailure(job, error, budget);
    } finally {
      clearTimeout(timeout);
    }
  }

  private async recordFailure(job: Job, error: unknown, budget: Budget | undefined): Promise<void> {
    const { sessionId, controller } = job;
    const kind = controller.signal.aborted ? (controller.signal.reason as AbortKind) : null;
    const usage = budget?.snapshot() ?? {};
    try {
      await getDb().researchTask.updateMany({ where: { sessionId, status: "RUNNING" }, data: { status: "PENDING" } });
      if (kind === "cancelled") {
        await appendEvent(sessionId, "run.cancelled", {}, { status: "CANCELLED", ...usage });
        return;
      }
      const message =
        kind === "timeout" ? "Research exceeded its maximum running time." : publicErrorMessage(error);
      console.error(`[research ${sessionId}] failed`, error);
      await appendEvent(sessionId, "run.failed", { message }, { status: "FAILED", errorMessage: message, ...usage });
    } catch (writeError) {
      // The session was most likely deleted while running.
      console.warn(`[research ${sessionId}] could not record the outcome`, writeError);
    }
  }
}

const globalStore = globalThis as unknown as { __jobManager?: JobManager };

export const jobManager = (globalStore.__jobManager ??= new JobManager());
