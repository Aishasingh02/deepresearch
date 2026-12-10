// Application operations. Every function takes the acting user's id and only
// touches that user's rows; foreign ids behave exactly like missing ones.
import type {
  CitationValidation,
  Coverage,
  ResearchLimits,
  ResearchMode,
  ResearchPlan,
  SessionDetailDTO,
  SessionStatus,
  SessionSummaryDTO,
} from "@/types/research";
import { getCheckpointer } from "../agent/checkpointer";
import { resolveLimits } from "../agent/limits";
import { jobManager, STALE_AFTER_MS } from "../agent/runner";
import { getDb } from "../db/client";
import { getEnv, missingProviderKeys } from "../env";
import { AppError } from "../errors";
import type { Prisma } from "../generated/prisma/client";
import { enforceRateLimit } from "../security/rate-limit";
import { appendEvent, defaultTitle } from "./prisma-store";

const notFound = () => new AppError("Research session not found.", 404, "not_found");

/** Marks sessions whose process disappeared (restart or crash) as interrupted. */
export async function reconcileStaleSessions(userId: string): Promise<void> {
  await getDb().researchSession.updateMany({
    where: {
      userId,
      status: { in: ["QUEUED", "RUNNING"] },
      id: { notIn: jobManager.heldIds() },
      OR: [{ heartbeatAt: null }, { heartbeatAt: { lt: new Date(Date.now() - STALE_AFTER_MS) } }],
    },
    data: { status: "INTERRUPTED", errorMessage: "The server stopped before this research finished." },
  });
}

async function owned(userId: string, sessionId: string) {
  const session = await getDb().researchSession.findFirst({
    where: { id: sessionId, userId },
    select: { id: true, status: true },
  });
  if (!session) throw notFound();
  return session;
}

export async function createSession(
  userId: string,
  input: { query: string; instructions: string; mode: ResearchMode; depth?: number | null },
) {
  return getDb().researchSession.create({
    data: {
      userId,
      title: defaultTitle(input.query),
      query: input.query,
      instructions: input.instructions,
      mode: input.mode,
      depth: input.depth ?? null,
      limits: resolveLimits(input.mode, input.depth) as unknown as Prisma.InputJsonValue,
    },
    select: { id: true },
  });
}

/** Queues a new, failed, cancelled or interrupted session. */
export async function startSession(userId: string, sessionId: string, intent: "start" | "resume"): Promise<void> {
  await reconcileStaleSessions(userId);
  await owned(userId, sessionId);
  const missing = missingProviderKeys();
  if (missing.length > 0) {
    throw new AppError(`Research is not configured. The server is missing: ${missing.join(", ")}.`, 503, "not_configured");
  }
  enforceRateLimit(`run:${userId}`, getEnv().RESEARCH_RUNS_PER_HOUR, 3_600_000);

  const from: SessionStatus[] = intent === "start" ? ["DRAFT"] : ["FAILED", "CANCELLED", "INTERRUPTED"];
  // The status condition makes concurrent start requests harmless.
  const { count } = await getDb().researchSession.updateMany({
    where: { id: sessionId, userId, status: { in: from } },
    data: { status: "QUEUED", cancelRequested: false, errorMessage: null, heartbeatAt: new Date() },
  });
  if (count === 0) {
    throw new AppError(
      intent === "start" ? "This research has already been started." : "This research cannot be resumed.",
      409,
      "conflict",
    );
  }
  await appendEvent(sessionId, "run.queued", {});
  jobManager.enqueue(sessionId, userId);
}

export async function cancelSession(userId: string, sessionId: string): Promise<void> {
  const session = await owned(userId, sessionId);
  if (session.status !== "QUEUED" && session.status !== "RUNNING") {
    throw new AppError("This research is not running.", 409, "conflict");
  }
  await jobManager.cancel(sessionId);
}

export async function renameSession(userId: string, sessionId: string, title: string): Promise<void> {
  const { count } = await getDb().researchSession.updateMany({ where: { id: sessionId, userId }, data: { title } });
  if (count === 0) throw notFound();
}

export async function deleteSession(userId: string, sessionId: string): Promise<void> {
  const session = await owned(userId, sessionId);
  if (session.status === "QUEUED" || session.status === "RUNNING") await jobManager.cancel(sessionId);
  await getDb().researchSession.delete({ where: { id: sessionId } });
  await (await getCheckpointer()).deleteThread(sessionId);
}

const summarySelect = {
  id: true,
  title: true,
  query: true,
  mode: true,
  status: true,
  createdAt: true,
  completedAt: true,
  _count: { select: { sources: true } },
} satisfies Prisma.ResearchSessionSelect;

type SummaryRow = Prisma.ResearchSessionGetPayload<{ select: typeof summarySelect }>;

const toSummary = (row: SummaryRow): SessionSummaryDTO => ({
  id: row.id,
  title: row.title,
  query: row.query,
  mode: row.mode,
  status: row.status,
  createdAt: row.createdAt.toISOString(),
  completedAt: row.completedAt?.toISOString() ?? null,
  sourceCount: row._count.sources,
});

export async function listSessions(userId: string, options: { search?: string; take?: number } = {}): Promise<SessionSummaryDTO[]> {
  await reconcileStaleSessions(userId);
  const search = options.search?.trim();
  const rows = await getDb().researchSession.findMany({
    where: {
      userId,
      ...(search
        ? { OR: [{ title: { contains: search, mode: "insensitive" } }, { query: { contains: search, mode: "insensitive" } }] }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: options.take ?? 100,
    select: summarySelect,
  });
  return rows.map(toSummary);
}

function estimatedCost(inputTokens: number, outputTokens: number): number | null {
  const env = getEnv();
  if (env.LLM_INPUT_COST_PER_MTOK === undefined || env.LLM_OUTPUT_COST_PER_MTOK === undefined) return null;
  return (inputTokens * env.LLM_INPUT_COST_PER_MTOK + outputTokens * env.LLM_OUTPUT_COST_PER_MTOK) / 1_000_000;
}

export async function getSessionDetail(userId: string, sessionId: string): Promise<SessionDetailDTO> {
  await reconcileStaleSessions(userId);
  const row = await getDb().researchSession.findFirst({
    where: { id: sessionId, userId },
    include: {
      tasks: { orderBy: [{ iteration: "asc" }, { createdAt: "asc" }] },
      sources: { orderBy: { ref: "asc" }, omit: { content: true } },
      findings: { orderBy: { createdAt: "asc" }, include: { evidence: { include: { source: { select: { ref: true } } } } } },
      report: true,
      _count: { select: { sources: true } },
    },
  });
  if (!row) throw notFound();

  return {
    ...toSummary(row),
    instructions: row.instructions,
    depth: row.depth,
    stage: row.stage,
    iteration: row.iteration,
    limits: row.limits as unknown as ResearchLimits,
    plan: row.plan as unknown as ResearchPlan | null,
    coverage: row.coverage as unknown as Coverage | null,
    stopReason: row.stopReason,
    errorMessage: row.errorMessage,
    usage: {
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      llmCalls: row.llmCalls,
      searchCalls: row.searchCalls,
      extractCalls: row.extractCalls,
      cacheHits: row.cacheHits,
      activeMs: row.activeMs,
    },
    estimatedCostUsd: estimatedCost(row.inputTokens, row.outputTokens),
    tasks: row.tasks.map((t) => ({
      key: t.key,
      query: t.query,
      purpose: t.purpose,
      aspectId: t.aspectId,
      iteration: t.iteration,
      status: t.status,
      resultCount: t.resultCount,
      error: t.error,
    })),
    sources: row.sources.map((s) => ({
      ref: s.ref,
      url: s.url,
      domain: s.domain,
      title: s.title,
      publishedAt: s.publishedAt,
      retrievedAt: s.retrievedAt.toISOString(),
      excerpt: s.excerpt,
      relevanceScore: s.relevanceScore,
      qualityScore: s.qualityScore,
      qualitySignals: s.qualitySignals as string[],
      citationNumber: s.citationNumber,
    })),
    findings: row.findings.map((f) => ({
      id: f.id,
      aspectId: f.aspectId,
      claim: f.claim,
      evidence: f.evidence.map((e) => ({ sourceRef: e.source.ref, quote: e.quote })),
    })),
    report: row.report
      ? { markdown: row.report.markdown, validation: row.report.validation as unknown as CitationValidation }
      : null,
  };
}

export async function getReport(userId: string, sessionId: string) {
  const row = await getDb().researchSession.findFirst({
    where: { id: sessionId, userId },
    select: { title: true, report: true },
  });
  if (!row) throw notFound();
  if (!row.report) throw new AppError("This research has no report yet.", 404, "not_found");
  return { title: row.title, markdown: row.report.markdown, validation: row.report.validation };
}

export async function getSource(userId: string, sessionId: string, ref: number) {
  const source = await getDb().researchSource.findFirst({
    where: { sessionId, ref, session: { userId } },
    include: { evidence: { include: { finding: { select: { claim: true } } } } },
  });
  if (!source) throw new AppError("Source not found.", 404, "not_found");
  return {
    ref: source.ref,
    url: source.url,
    title: source.title,
    domain: source.domain,
    publishedAt: source.publishedAt,
    retrievedAt: source.retrievedAt.toISOString(),
    content: source.content,
    evidence: source.evidence.map((e) => ({ claim: e.finding.claim, quote: e.quote })),
  };
}
