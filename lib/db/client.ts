import { PrismaPg } from "@prisma/adapter-pg";
import { getEnv } from "../env";
import { PrismaClient } from "../generated/prisma/client";

const globalStore = globalThis as unknown as { __prisma?: PrismaClient };

export function getDb(): PrismaClient {
  return (globalStore.__prisma ??= new PrismaClient({
    adapter: new PrismaPg({ connectionString: getEnv().DATABASE_URL }),
  }));
}
