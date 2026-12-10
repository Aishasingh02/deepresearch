import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { getEnv } from "../env";

const globalStore = globalThis as unknown as { __checkpointer?: Promise<PostgresSaver> };

/** Checkpoints live in their own schema, outside Prisma's management. */
export function getCheckpointer(): Promise<PostgresSaver> {
  return (globalStore.__checkpointer ??= (async () => {
    const saver = PostgresSaver.fromConnString(getEnv().DATABASE_URL, { schema: "langgraph" });
    await saver.setup();
    return saver;
  })().catch((error) => {
    globalStore.__checkpointer = undefined;
    throw error;
  }));
}
