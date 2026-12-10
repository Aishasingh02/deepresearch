// Server-sent events for one session. The database is the source of truth for
// events; the in-process bus only says "look again", so ordering stays correct
// and reconnects resume from Last-Event-ID.
import { jobManager } from "../agent/runner";
import { getDb } from "../db/client";
import { reconcileStaleSessions } from "../research/service";
import { subscribe } from "./bus";

const POLL_MS = 1500;
const KEEPALIVE_MS = 15_000;
const PAGE = 200;

export function researchEventStream(args: { sessionId: string; userId: string; after: number; signal: AbortSignal }) {
  const { sessionId, userId, signal } = args;
  const encoder = new TextEncoder();
  let cleanup = () => {};

  return new ReadableStream<Uint8Array>({
    start(controller) {
      let lastSeq = args.after;
      let closed = false;
      let syncing = false;
      let dirty = false;
      let polls = 0;

      const write = (chunk: string) => {
        if (!closed) controller.enqueue(encoder.encode(chunk));
      };
      const send = (event: string, data: unknown, id?: number) =>
        write(`${id === undefined ? "" : `id: ${id}\n`}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

      const close = () => {
        if (closed) return;
        cleanup();
        try {
          controller.close();
        } catch {
          // The client already went away.
        }
      };

      const sync = async () => {
        if (closed) return;
        if (syncing) {
          dirty = true;
          return;
        }
        syncing = true;
        try {
          do {
            dirty = false;
            const db = getDb();
            // Read status before events: a final status is committed together with its event.
            const session = await db.researchSession.findFirst({
              where: { id: sessionId, userId },
              select: { status: true },
            });
            const events = await db.researchEvent.findMany({
              where: { sessionId, seq: { gt: lastSeq } },
              orderBy: { seq: "asc" },
              take: PAGE,
            });
            for (const e of events) {
              send("research", { seq: e.seq, type: e.type, payload: e.payload, createdAt: e.createdAt }, e.seq);
              lastSeq = e.seq;
            }
            if (events.length === PAGE) dirty = true;
            else if (!session || (session.status !== "QUEUED" && session.status !== "RUNNING")) {
              send("end", { status: session?.status ?? "DELETED" });
              close();
            }
          } while (dirty && !closed);
        } catch (error) {
          console.error(`[sse ${sessionId}]`, error);
          close();
        } finally {
          syncing = false;
        }
      };

      const unsubscribe = subscribe(sessionId, (message) => {
        if (message.kind === "draft") send("draft", message.message);
        else void sync();
      });
      const poll = setInterval(() => {
        if (++polls % 10 === 0) void reconcileStaleSessions(userId).catch(() => {});
        void sync();
      }, POLL_MS);
      const keepalive = setInterval(() => write(": keepalive\n\n"), KEEPALIVE_MS);

      cleanup = () => {
        closed = true;
        unsubscribe();
        clearInterval(poll);
        clearInterval(keepalive);
        signal.removeEventListener("abort", close);
      };
      signal.addEventListener("abort", close);

      write("retry: 2000\n\n");
      // Taken in the same tick as the subscription, so no delta is lost or repeated.
      const draft = jobManager.draft(sessionId);
      if (draft) send("draft", { type: "snapshot", text: draft });
      void sync();
    },
    cancel() {
      cleanup();
    },
  });
}
