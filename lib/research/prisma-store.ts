import { getDb } from "../db/client";
import type { Prisma, ResearchSource } from "../generated/prisma/client";
import { publish } from "../streaming/bus";
import type { AgentSource } from "./model";
import type { ResearchStore } from "./store";

export const defaultTitle = (query: string) => {
  const line = query.replace(/\s+/g, " ").trim();
  return line.length > 90 ? `${line.slice(0, 87)}...` : line;
};

const json = (value: unknown) => value as Prisma.InputJsonValue;

/**
 * Writes an event and, in the same transaction, any session change that must be
 * visible together with it (such as a final status).
 */
export async function appendEvent(
  sessionId: string,
  type: string,
  payload: Record<string, unknown>,
  sessionData: Prisma.ResearchSessionUpdateInput = {},
): Promise<void> {
  const db = getDb();
  await db.$transaction(async (tx) => {
    const { eventSeq } = await tx.researchSession.update({
      where: { id: sessionId },
      data: { ...sessionData, eventSeq: { increment: 1 } },
      select: { eventSeq: true },
    });
    await tx.researchEvent.create({ data: { sessionId, seq: eventSeq, type, payload: json(payload) } });
  });
  publish(sessionId, { kind: "event" });
}

function toAgentSource(row: ResearchSource): AgentSource {
  return {
    ref: row.ref,
    url: row.url,
    urlHash: row.urlHash,
    domain: row.domain,
    title: row.title,
    publishedAt: row.publishedAt,
    retrievedAt: row.retrievedAt.toISOString(),
    excerpt: row.excerpt,
    content: row.content,
    relevanceScore: row.relevanceScore,
    qualityScore: row.qualityScore,
    qualitySignals: row.qualitySignals as string[],
    processed: false,
  };
}

export function createPrismaStore(sessionId: string): ResearchStore {
  const db = getDb();
  const updateSession = (data: Prisma.ResearchSessionUpdateInput) =>
    db.researchSession.update({ where: { id: sessionId }, data, select: { id: true } });

  return {
    async setStage(stage) {
      await updateSession({ stage });
    },

    async savePlan(plan) {
      const session = await db.researchSession.update({
        where: { id: sessionId },
        data: { plan: json(plan) },
        select: { query: true },
      });
      // Only replaces the automatic title, never one the user chose.
      await db.researchSession.updateMany({
        where: { id: sessionId, title: defaultTitle(session.query) },
        data: { title: plan.title },
      });
    },

    async saveTasks(tasks) {
      for (const task of tasks) {
        const data = {
          query: task.query,
          purpose: task.purpose,
          aspectId: task.aspectId,
          iteration: task.iteration,
          status: task.status,
          resultCount: task.resultCount,
          error: task.error,
          startedAt: task.status === "RUNNING" ? new Date() : undefined,
          completedAt: ["COMPLETED", "FAILED", "SKIPPED"].includes(task.status) ? new Date() : undefined,
        };
        await db.researchTask.upsert({
          where: { sessionId_key: { sessionId, key: task.key } },
          create: { sessionId, key: task.key, ...data },
          update: data,
        });
      }
    },

    async addSource(candidate) {
      const existing = await db.researchSource.findUnique({
        where: { sessionId_urlHash: { sessionId, urlHash: candidate.urlHash } },
      });
      if (existing) return { source: toAgentSource(existing), isNew: false };
      const last = await db.researchSource.aggregate({ where: { sessionId }, _max: { ref: true } });
      const row = await db.researchSource.create({
        data: { ...candidate, qualitySignals: json(candidate.qualitySignals), sessionId, ref: (last._max.ref ?? 0) + 1 },
      });
      return { source: toAgentSource(row), isNew: true };
    },

    async updateSourceContent(ref, content) {
      await db.researchSource.update({ where: { sessionId_ref: { sessionId, ref } }, data: { content } });
    },

    async saveFindings(findings) {
      const sources = await db.researchSource.findMany({ where: { sessionId }, select: { id: true, ref: true } });
      const idByRef = new Map(sources.map((s) => [s.ref, s.id]));
      for (const finding of findings) {
        const row = await db.researchFinding.upsert({
          where: { sessionId_key: { sessionId, key: finding.key } },
          create: { sessionId, key: finding.key, aspectId: finding.aspectId, claim: finding.claim },
          update: {},
          select: { id: true },
        });
        await db.findingEvidence.createMany({
          data: finding.evidence
            .filter((e) => idByRef.has(e.sourceRef))
            .map((e) => ({ findingId: row.id, sourceId: idByRef.get(e.sourceRef)!, quote: e.quote })),
          skipDuplicates: true,
        });
      }
    },

    async saveCoverage(coverage, iteration, stopReason) {
      await updateSession({ coverage: json(coverage), iteration, stopReason });
    },

    async saveReport(markdown, validation, citedRefs) {
      await db.$transaction([
        db.researchReport.upsert({
          where: { sessionId },
          create: { sessionId, markdown, validation: json(validation) },
          update: { markdown, validation: json(validation) },
        }),
        db.researchSource.updateMany({ where: { sessionId }, data: { citationNumber: null } }),
        ...citedRefs.map((ref, i) =>
          db.researchSource.update({ where: { sessionId_ref: { sessionId, ref } }, data: { citationNumber: i + 1 } }),
        ),
      ]);
    },

    async saveUsage(usage) {
      await updateSession(usage);
    },

    appendEvent: (type, payload) => appendEvent(sessionId, type, payload),
  };
}
