import { EventEmitter } from "node:events";
import type { DraftMessage } from "@/types/research";

export type BusMessage = { kind: "event" } | { kind: "draft"; message: DraftMessage };

const globalStore = globalThis as unknown as { __researchBus?: EventEmitter };
const emitter = (globalStore.__researchBus ??= new EventEmitter().setMaxListeners(0));

export function publish(sessionId: string, message: BusMessage): void {
  emitter.emit(sessionId, message);
}

export function subscribe(sessionId: string, listener: (message: BusMessage) => void): () => void {
  emitter.on(sessionId, listener);
  return () => emitter.off(sessionId, listener);
}
