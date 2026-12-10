import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // "prisma generate" must work without a database, so this is not required here.
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
